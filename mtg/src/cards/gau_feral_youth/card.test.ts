// Per-card oracle test for Gau, Feral Youth:
// "Rage — Whenever Gau attacks, put a +1/+1 counter on it.
//  At the beginning of each end step, if a card left your graveyard this turn,
//  Gau deals damage equal to its power to each opponent."
import { MState, makeState, mtgCard, readyCreature, act, declareAttackers, passUntil, calculatePower } from '../../tests/harness.js';

// A hand-built battlefield never runs registerPrintedAbilities, so seed Gau's
// trigger rows the way the real entry path would (one row per instance/key).
const gauRow = (cid: string, key: string) =>
    ({ instanceId: `${key}_${cid}`, sourceInstanceId: cid, sourceTemplateId: 'gau_feral_youth', kind: 'trigger' as const, key, order: 0 });
const withRows = (s: MState, rows: object[]): MState => ({ ...s, effects: [...(s.effects ?? []), ...rows] } as MState);

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 20 && s.fields.stack.length > 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};
const setGyLeft = (s: MState, e: Record<string, number>): MState =>
    ({ ...s, counters: { ...s.counters, cards_left_graveyard_this_turn: { ...s.counters.cards_left_graveyard_this_turn, ...e } } });

describe('Gau, Feral Youth — Rage counter + end-step graveyard-leave burn', () => {
    it('Rage: attacking puts a +1/+1 counter on Gau, raising its power', () => {
        let s = makeState({ phaseId: 'combat_attackers', battlefield: { player_1: [readyCreature('gau', 'gau_feral_youth')], player_2: [] } });
        s = withRows(s, [gauRow('gau', 'rage')]);
        const dec = declareAttackers(s, 'player_1', ['gau']);
        expect(dec.error).toBeUndefined();
        s = resolveStack(dec.state);
        const gau = s.fields.battlefield.player_1!.find(c => c.id === 'gau')!;
        expect(gau.counters!.plus1).toBe(1);
        expect(calculatePower(s, gau)).toBe(3); // 2/2 base +1/+1
    });

    it('Rage does not fire when Gau is not among the declared attackers', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('gau', 'gau_feral_youth'), readyCreature('bear', 'worldspine_wurm')], player_2: [] } });
        s = withRows(s, [gauRow('gau', 'rage')]);
        const dec = declareAttackers(s, 'player_1', ['bear']); // Gau stays home
        expect(dec.error).toBeUndefined();
        s = resolveStack(dec.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gau')!.counters?.plus1 ?? 0).toBe(0);
    });

    it('BATCHED rage: Gau among multiple attackers fires exactly once (one counter)', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('gau', 'gau_feral_youth'), readyCreature('bear', 'worldspine_wurm')], player_2: [] } });
        s = withRows(s, [gauRow('gau', 'rage')]);
        const dec = declareAttackers(s, 'player_1', ['gau', 'bear']); // both attack in one event
        expect(dec.error).toBeUndefined();
        s = resolveStack(dec.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gau')!.counters!.plus1).toBe(1); // once, not doubled
    });

    it('Rampage: a card that left your graveyard this turn burns each opponent for Gau\'s power at end step', () => {
        let s = makeState({ phaseId: 'main1',
            battlefield: { player_1: [readyCreature('gau', 'gau_feral_youth')], player_2: [] },
            deck: { player_1: [mtgCard('l1', 'island')], player_2: [mtgCard('l2', 'island')] } });
        s = withRows(s, [gauRow('gau', 'rampage')]);
        s = setGyLeft(s, { player_1: 1 }); // a card left player_1's graveyard this turn
        s = passUntil(s, 'end', 'player_1'); // end step → rampage fires
        s = resolveStack(s);
        expect(s.counters.health.player_2).toBe(18); // Gau's power = 2
        expect(s.counters.health.player_1).toBe(20); // only opponents are burned
    });

    it('Rampage does nothing if no card left your graveyard this turn', () => {
        let s = makeState({ phaseId: 'main1',
            battlefield: { player_1: [readyCreature('gau', 'gau_feral_youth')], player_2: [] },
            deck: { player_1: [mtgCard('l1', 'island')], player_2: [mtgCard('l2', 'island')] } });
        s = withRows(s, [gauRow('gau', 'rampage')]);
        s = passUntil(s, 'end', 'player_1');
        s = resolveStack(s);
        expect(s.counters.health.player_2).toBe(20); // no burn
    });

    // BATCHED trigger: END_STEP_BEGAN is ONE event; each player controls a Gau
    // (legend rule groups per-player, so both survive), and both rampage
    // triggers fire off that single event. Two sources, one snapshot — each
    // reads its OWN controller's graveyard-leave counter and burns its OWN
    // opponent. A same-snapshot collision would drop or cross one firing.
    it('BATCHED: two Gaus (one per player) both fire off one end-step event', () => {
        let s = makeState({ phaseId: 'main1',
            battlefield: { player_1: [readyCreature('gauA', 'gau_feral_youth')], player_2: [readyCreature('gauB', 'gau_feral_youth')] },
            deck: { player_1: [mtgCard('l1', 'island')], player_2: [mtgCard('l2', 'island')] } });
        s = withRows(s, [gauRow('gauA', 'rampage'), gauRow('gauB', 'rampage')]);
        s = setGyLeft(s, { player_1: 1, player_2: 1 }); // both had a card leave
        s = passUntil(s, 'end', 'player_1'); // player_1's end step — fires for EACH Gau
        s = resolveStack(s);
        expect(s.counters.health.player_1).toBe(18); // gauB (player_2's) burned player_1 for 2
        expect(s.counters.health.player_2).toBe(18); // gauA (player_1's) burned player_2 for 2
    });
});
