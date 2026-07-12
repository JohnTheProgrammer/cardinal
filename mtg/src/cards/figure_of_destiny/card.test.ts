// Per-card oracle test for Figure of Destiny. Shared driver + toolkit come from
// the MTG test harness barrel (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, currentSubtypes, hasKeyword } from '../../tests/harness.js';

// {R/W} 1/1 Kithkin — three staged self-upgrades, each gated on the current
// stage and re-checked at resolution:
//   {R/W}            → 2/2 Kithkin Spirit
//   {R/W}{R/W}{R/W}  → (if Spirit) 4/4 Kithkin Spirit Warrior
//   {R/W}×6          → (if Warrior) 8/8 Kithkin Spirit Warrior Avatar, flying + first strike
const castFigure = (id: string): MState => {
    let s = makeState({
        floating: { player_1: 'R'.repeat(24), player_2: '' },
        hand: { player_1: [mtgCard(id, 'figure_of_destiny')], player_2: [] },
    });
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: id });
    if (cast.error) throw new Error(cast.error);
    s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield
    return s;
};
const fig = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;
const activate = (s: MState, sourceId: string, key: string) => {
    const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId, abilityKey: key, targets: [] });
    return { error: r.error, state: r.error ? s : drainStack(r.state) };
};

describe('Figure of Destiny — staged self-upgrade', () => {
    it('enters as a plain 1/1 Kithkin', () => {
        const s = castFigure('fig');
        const f = fig(s, 'fig');
        expect(calculatePower(s, f)).toBe(1);
        expect(calculateToughness(s, f)).toBe(1);
        expect(currentSubtypes(s, f)).toEqual(['Kithkin']);
    });

    it('first activation makes a 2/2 Kithkin Spirit', () => {
        let s = castFigure('fig');
        const up = activate(s, 'fig', 'spirit');
        expect(up.error).toBeUndefined();
        s = up.state;
        const f = fig(s, 'fig');
        expect(f.counters!.stage).toBe(2);
        expect(calculatePower(s, f)).toBe(2);
        expect(calculateToughness(s, f)).toBe(2);
        expect(currentSubtypes(s, f)).toEqual(['Kithkin', 'Spirit']);
    });

    it('the whole ladder: Spirit → 4/4 Warrior → 8/8 Avatar with flying and first strike', () => {
        let s = castFigure('fig');
        s = activate(s, 'fig', 'spirit').state;
        const warrior = activate(s, 'fig', 'warrior');
        expect(warrior.error).toBeUndefined();
        s = warrior.state;
        let f = fig(s, 'fig');
        expect(f.counters!.stage).toBe(3);
        expect(calculatePower(s, f)).toBe(4);
        expect(currentSubtypes(s, f)).toEqual(['Kithkin', 'Spirit', 'Warrior']);
        const avatar = activate(s, 'fig', 'avatar');
        expect(avatar.error).toBeUndefined();
        s = avatar.state;
        f = fig(s, 'fig');
        expect(f.counters!.stage).toBe(4);
        expect(calculatePower(s, f)).toBe(8);
        expect(calculateToughness(s, f)).toBe(8);
        expect(currentSubtypes(s, f)).toEqual(['Kithkin', 'Spirit', 'Warrior', 'Avatar']);
        expect(hasKeyword(s, f, 'flying')).toBe(true);
        expect(hasKeyword(s, f, 'firstStrike')).toBe(true);
    });

    it('the higher activations are gated on the current stage', () => {
        const s = castFigure('fig'); // stage 1
        expect(activate(s, 'fig', 'warrior').error).toBeDefined(); // not a Spirit yet
        expect(activate(s, 'fig', 'avatar').error).toBeDefined();  // not a Warrior yet
    });

    it('BATCHED: two Figures each climb to Avatar → both gain flying, no ADD_EFFECT id collision', () => {
        // Build one board with two Figures, cast for real so each registers its
        // own printed static modifier, then walk both to stage 4.
        let s = makeState({
            floating: { player_1: 'R'.repeat(40), player_2: '' },
            hand: { player_1: [mtgCard('f1', 'figure_of_destiny'), mtgCard('f2', 'figure_of_destiny')], player_2: [] },
        });
        for (const id of ['f1', 'f2']) {
            const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: id });
            expect(cast.error).toBeUndefined();
            s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        for (const id of ['f1', 'f2']) {
            for (const key of ['spirit', 'warrior', 'avatar']) {
                const up = activate(s, id, key);
                expect(up.error).toBeUndefined();
                s = up.state;
            }
        }
        const f1 = fig(s, 'f1'); const f2 = fig(s, 'f2');
        expect(calculatePower(s, f1)).toBe(8);
        expect(calculatePower(s, f2)).toBe(8);
        expect(hasKeyword(s, f1, 'flying')).toBe(true);
        expect(hasKeyword(s, f2, 'flying')).toBe(true);
        // Each Figure's avatar_wings row is source-keyed → two distinct rows.
        const wings = (s.effects ?? []).filter(e => e.key === 'avatar_wings');
        expect(wings).toHaveLength(2);
        expect(new Set(wings.map(w => w.targetId)).size).toBe(2);
    });
});
