// Per-card oracle test for Figure of Fable. Shared driver + toolkit come from
// the MTG test harness barrel (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, currentSubtypes, hasKeyword } from '../../tests/harness.js';

// {G/W} 1/1 Kithkin — staged self-upgrades:
//   {G/W}            → 2/3 Kithkin Scout
//   {1}{G/W}{G/W}    → (if Scout) 4/5 Kithkin Soldier
//   {3}{G/W}{G/W}{G/W} → (if Soldier) 7/8 Kithkin Avatar, protection from your opponents
const castFigure = (id: string, s0?: MState): MState => {
    let s = s0 ?? makeState({
        floating: { player_1: 'G'.repeat(40), player_2: '' },
        hand: { player_1: [mtgCard(id, 'figure_of_fable')], player_2: [] },
    });
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: id });
    if (cast.error) throw new Error(cast.error);
    s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    return s;
};
const fig = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;
const activate = (s: MState, sourceId: string, key: string) => {
    const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId, abilityKey: key, targets: [] });
    return { error: r.error, state: r.error ? s : drainStack(r.state) };
};

describe('Figure of Fable — staged self-upgrade', () => {
    it('enters as a plain 1/1 Kithkin', () => {
        const s = castFigure('fig');
        const f = fig(s, 'fig');
        expect(calculatePower(s, f)).toBe(1);
        expect(calculateToughness(s, f)).toBe(1);
        expect(currentSubtypes(s, f)).toEqual(['Kithkin']);
    });

    it('first activation makes a 2/3 Kithkin Scout', () => {
        let s = castFigure('fig');
        const up = activate(s, 'fig', 'scout');
        expect(up.error).toBeUndefined();
        s = up.state;
        const f = fig(s, 'fig');
        expect(f.counters!.stage).toBe(2);
        expect(calculatePower(s, f)).toBe(2);
        expect(calculateToughness(s, f)).toBe(3);
        expect(currentSubtypes(s, f)).toEqual(['Kithkin', 'Scout']);
    });

    it('the whole ladder: Scout → 4/5 Soldier → 7/8 Avatar with hexproof, unblockable, protection', () => {
        let s = castFigure('fig');
        s = activate(s, 'fig', 'scout').state;
        const soldier = activate(s, 'fig', 'soldier');
        expect(soldier.error).toBeUndefined();
        s = soldier.state;
        let f = fig(s, 'fig');
        expect(f.counters!.stage).toBe(3);
        expect(calculatePower(s, f)).toBe(4);
        expect(calculateToughness(s, f)).toBe(5);
        expect(currentSubtypes(s, f)).toEqual(['Kithkin', 'Soldier']);
        const avatar = activate(s, 'fig', 'avatar');
        expect(avatar.error).toBeUndefined();
        s = avatar.state;
        f = fig(s, 'fig');
        expect(f.counters!.stage).toBe(4);
        expect(calculatePower(s, f)).toBe(7);
        expect(calculateToughness(s, f)).toBe(8);
        expect(currentSubtypes(s, f)).toEqual(['Kithkin', 'Avatar']);
        expect(hasKeyword(s, f, 'hexproof')).toBe(true);
        expect(hasKeyword(s, f, 'cantBeBlocked')).toBe(true);
        // "protection from each of your opponents" is a damage-prevention row.
        expect((s.effects ?? []).some(e => e.instanceId === 'protection_players_fig' && e.key === 'protection_from_players')).toBe(true);
    });

    it('the higher activations are gated on the current stage', () => {
        const s = castFigure('fig'); // stage 1
        expect(activate(s, 'fig', 'soldier').error).toBeDefined(); // not a Scout yet
        expect(activate(s, 'fig', 'avatar').error).toBeDefined();  // not a Soldier yet
    });

    it('BATCHED: two Figures each climb to Avatar → distinct grant + protection rows, no ADD_EFFECT collision', () => {
        let s = makeState({
            floating: { player_1: 'G'.repeat(80), player_2: '' },
            hand: { player_1: [mtgCard('f1', 'figure_of_fable'), mtgCard('f2', 'figure_of_fable')], player_2: [] },
        });
        for (const id of ['f1', 'f2']) s = castFigure(id, s);
        for (const id of ['f1', 'f2']) {
            for (const key of ['scout', 'soldier', 'avatar']) {
                const up = activate(s, id, key);
                expect(up.error).toBeUndefined();
                s = up.state;
            }
        }
        expect(calculatePower(s, fig(s, 'f1'))).toBe(7);
        expect(calculatePower(s, fig(s, 'f2'))).toBe(7);
        expect(hasKeyword(s, fig(s, 'f1'), 'hexproof')).toBe(true);
        expect(hasKeyword(s, fig(s, 'f2'), 'hexproof')).toBe(true);
        const shields = (s.effects ?? []).filter(e => e.key === 'avatar_shield');
        const prots = (s.effects ?? []).filter(e => e.key === 'protection_from_players');
        expect(shields).toHaveLength(2);
        expect(prots).toHaveLength(2);
        expect(new Set(prots.map(p => p.instanceId)).size).toBe(2); // unique mint ids
    });
});
