// Per-card oracle test for Wrenn and Six — {R}{G} Legendary Planeswalker.
//   +1 reclaim: return up to one target land card from your graveyard to hand.
//   −1 zap:     Wrenn and Six deals 1 damage to any target.
//   −7 seasons: emblem granting instants/sorceries in your graveyard retrace.
// The −7 retrace-cast end-to-end lives in tests/cube-wave-9-planeswalkers-...;
// this file audits +1/−1 (uncovered there) plus the loyalty timing guards.
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

// A hand-built battlefield Wrenn: printed loyalty, cleared per-turn latch, and a
// `source` counter (zap stamps it as its damage source).
const wrenn = (loyalty: number) =>
    ({ ...mtgCard('wrenn', 'wrenn_and_six'), counters: { loyalty, activations_loyalty: 0, source: 'wrenn' } }) as MtgCardInstance;

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 40 && (s.fields.stack.length > 0 || s.fields.pending_choices.some(c => c.entityId === 'order_triggers')); i++) {
        const pc = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
        if (pc) {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        if (s.fields.pending_choices.length > 0) break;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};
const wc = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'wrenn');

describe('Wrenn and Six — three loyalty abilities', () => {
    it('+1 reclaim: returns a targeted land from your graveyard to hand, loyalty 3→4', () => {
        let s = makeState({
            graveyard: { player_1: [mtgCard('ld', 'island'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [wrenn(3)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'reclaim', targets: ['ld'] });
        expect(r.error).toBeUndefined();
        expect(wc(r.state)!.counters!.loyalty).toBe(4);
        s = resolveStack(r.state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'ld')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ld')).toBe(false);
        // a nonland card in the same graveyard is not a legal target.
        expect(act(makeState({ graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [wrenn(3)], player_2: [] } }),
            'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'reclaim', targets: ['bolt'] }).error).toBeDefined();
    });

    it('+1 reclaim is "up to one": with an empty graveyard it still resolves, loyalty rises, nothing returns', () => {
        let s = makeState({ graveyard: { player_1: [], player_2: [] }, battlefield: { player_1: [wrenn(3)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'reclaim', targets: [] });
        expect(r.error).toBeUndefined();
        expect(wc(r.state)!.counters!.loyalty).toBe(4);
        s = resolveStack(r.state);
        expect(s.fields.hand.player_1!.length).toBe(0); // "up to one" — declined
        // and you cannot name TWO lands ("up to ONE target").
        const two = makeState({ graveyard: { player_1: [mtgCard('l1', 'island'), mtgCard('l2', 'island')], player_2: [] },
            battlefield: { player_1: [wrenn(3)], player_2: [] } });
        expect(act(two, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'reclaim', targets: ['l1', 'l2'] }).error).toBeDefined();
    });

    it('−1 zap: deals 1 damage to a player (loyalty 3→2)', () => {
        let s = makeState({ battlefield: { player_1: [wrenn(3)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'zap', targets: ['player_2'] });
        expect(r.error).toBeUndefined();
        expect(wc(r.state)!.counters!.loyalty).toBe(2);
        s = resolveStack(r.state);
        expect(s.counters.health.player_2).toBe(19); // 20 − 1
    });

    it('−1 zap: deals 1 damage to a creature (the other target kind)', () => {
        let s = makeState({ battlefield: { player_1: [wrenn(3)], player_2: [readyCreature('bear', 'grizzly_bears')] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'zap', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = resolveStack(r.state);
        const bear = s.fields.battlefield.player_2!.find(c => c.id === 'bear')!;
        expect(bear.counters!.damage).toBe(1); // 1 marked; a 2/2 survives
    });

    it('−7 seasons: yields the player-anchored retrace emblem row; paying 7 empties Wrenn to the graveyard', () => {
        let s = makeState({ battlefield: { player_1: [wrenn(7)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'seasons' });
        expect(r.error).toBeUndefined();
        s = resolveStack(r.state);
        expect((s.effects ?? []).some(e => e.kind === 'permission' && e.key === 'retrace' && e.targetId === 'player_1')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'wrenn')).toBe(false); // 0 loyalty → SBA
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'wrenn')).toBe(true);
    });

    it('loyalty guards: one activation per turn, and minus abilities keep sorcery timing', () => {
        // Second activation the same turn is rejected.
        let s = makeState({ battlefield: { player_1: [wrenn(3)], player_2: [] } });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'zap', targets: ['player_2'] }).state;
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'reclaim', targets: [] }).error).toMatch(/once|activat|already/i);
        // −7 is unpayable at loyalty 3.
        const low = makeState({ battlefield: { player_1: [wrenn(3)], player_2: [] } });
        expect(act(low, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'seasons' }).error).toMatch(/loyalty/i);
        // A loyalty ability can't be activated on the opponent's turn (sorcery timing).
        const offTurn = makeState({ activePlayerId: 'player_2', priority: 'player_1',
            battlefield: { player_1: [wrenn(3)], player_2: [] } });
        expect(act(offTurn, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'zap', targets: ['player_2'] }).error).toMatch(/turn|timing|sorcery/i);
    });
});
