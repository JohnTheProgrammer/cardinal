// Per-card oracle test for Vivi Ornitier:
//   "{0}: Add X mana in any combination of {U} and/or {R}, where X is Vivi
//    Ornitier's power. Activate only during your turn and only once each turn."
//   "Whenever you cast a noncreature spell, put a +1/+1 counter on Vivi Ornitier
//    and it deals 1 damage to each opponent."
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown>) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const sparkRow = (iid: string, src: string, order: number) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'vivi_ornitier', kind: 'trigger', key: 'spark', order });
const vivi = (s: MState) => s.fields.battlefield.player_1!.find(c => c.entityId === 'vivi_ornitier')!;
// Resolve a cast Opt: settle the spark trigger, then answer Opt's own scry.
const resolveWithScry = (s: MState): MState =>
    drainStack(s, (st, pc) => pc.entityId.includes('scry')
        ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state : null);

describe('Vivi Ornitier — noncreature-cast trigger + dynamic X mana ability', () => {
    it('casting a noncreature spell: +1/+1 counter on Vivi and 1 damage to each opponent', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('o', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [onField('vv', 'vivi_ornitier', { tapped: false, summoningSickness: false, damage: 0 })], player_2: [] },
        });
        s = { ...s, effects: [sparkRow('sp', 'vv', 0)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'o' });
        expect(cast.error).toBeUndefined();
        s = resolveWithScry(cast.state);
        expect(vivi(s).counters!.plus1).toBe(1);
        expect(s.counters.health.player_2).toBe(19); // 1 damage to the opponent
    });

    it('BATCHED (one source, two events): two noncreature casts → +2 counters, 2 damage', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('o1', 'opt'), mtgCard('o2', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [onField('vv', 'vivi_ornitier', { tapped: false, summoningSickness: false, damage: 0 })], player_2: [] },
        });
        s = { ...s, effects: [sparkRow('sp', 'vv', 0)] } as MState;
        s = resolveWithScry(act(s, 'CAST_SPELL', 'player_1', { cardId: 'o1' }).state);
        s = resolveWithScry(act(s, 'CAST_SPELL', 'player_1', { cardId: 'o2' }).state);
        expect(vivi(s).counters!.plus1).toBe(2);
        expect(s.counters.health.player_2).toBe(18); // 1 + 1
    });

    it('casting a CREATURE spell does not trigger the spark', () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            hand: { player_1: [mtgCard('br', 'basking_rootwalla')], player_2: [] },
            battlefield: { player_1: [onField('vv', 'vivi_ornitier', { tapped: false, summoningSickness: false, damage: 0 })], player_2: [] },
        });
        s = { ...s, effects: [sparkRow('sp', 'vv', 0)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'br' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(vivi(s).counters!.plus1 ?? 0).toBe(0); // no counter
        expect(s.counters.health.player_2).toBe(20); // no damage
    });

    it('{0} mana ability: adds X = power mana, split by uCount between {U} and {R}', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [onField('vv', 'vivi_ornitier', { tapped: false, summoningSickness: false, damage: 0, plus1: 2 })], player_2: [] },
        });
        // power 2, one U requested → "UR".
        const a = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'vv', abilityKey: 'surge', uCount: 1 });
        expect(a.error).toBeUndefined();
        expect([...(a.state.counters.floating_mana.player_1 ?? '')].sort().join('')).toBe('RU');

        // uCount omitted → all U (default X): "UU".
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'vv', abilityKey: 'surge' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('UU');
    });

    it('once-per-turn latch: the {0} ability cannot be activated twice in a turn', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [onField('vv', 'vivi_ornitier', { tapped: false, summoningSickness: false, damage: 0, plus1: 2 })], player_2: [] },
        });
        const first = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'vv', abilityKey: 'surge', uCount: 2 });
        expect(first.error).toBeUndefined();
        s = first.state;
        expect(s.counters.floating_mana.player_1).toBe('UU');
        const second = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'vv', abilityKey: 'surge', uCount: 2 });
        expect(second.error).toMatch(/already been activated this turn/i);
    });

    it("only during your turn: unavailable on the opponent's turn", () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [onField('vv', 'vivi_ornitier', { tapped: false, summoningSickness: false, damage: 0, plus1: 2 })], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'vv', abilityKey: 'surge', uCount: 1 });
        expect(res.error).toBeDefined(); // availableIf (your turn) gates it out
    });
});
