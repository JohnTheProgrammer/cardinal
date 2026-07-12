// Per-card oracle test, co-located with the card def.
// Oracle: "Converge — Target player draws X cards, Together as One deals X
// damage to any target, and you gain X life, where X is the number of colors
// of mana spent to cast this spell." X must be the count of DISTINCT colors
// spent, not the raw mana count (mirrors Pentad Prism's Sunburst counting —
// pentad_prism/card.test.ts).
import { makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Together as One — Converge', () => {
    it('X = number of DISTINCT colors spent on the {6} (not the raw mana count)', () => {
        let s = makeState({
            floating: { player_1: 'WUBCCC', player_2: '' }, // {6} paid with W+U+B + 3 generic -> 3 distinct colors
            hand: { player_1: [mtgCard('tao', 'together_as_one')], player_2: [] },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')] },
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tao', targets: ['player_2', 'bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.hand.player_2).toHaveLength(3); // drew X=3
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false); // 3 damage kills a 2/2
        expect(s.counters.health.player_1).toBe(23); // gained X=3 life
    });

    it('all-generic payment (no colored mana spent) gives X=0 — legal, but nothing happens', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCC', player_2: '' },
            hand: { player_1: [mtgCard('tao', 'together_as_one')], player_2: [] },
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tao', targets: ['player_2', 'bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.hand.player_2 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(true); // no damage, still alive
        expect(s.counters.health.player_1).toBe(20);
    });

    it('the second target accepts "any target" (creature/planeswalker/player) but REJECTS a land — no Battle type in this cube', () => {
        let s = makeState({
            floating: { player_1: 'WUBCCC', player_2: '' },
            hand: { player_1: [mtgCard('tao', 'together_as_one')], player_2: [] },
            battlefield: { player_2: [{ ...mtgCard('isl', 'island'), counters: { tapped: false } }], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tao', targets: ['player_2', 'isl'] });
        expect(cast.error).toBeTruthy();

        const asPlayer = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tao', targets: ['player_2', 'player_2'] });
        expect(asPlayer.error).toBeUndefined(); // a player is a legal "any target"
    });

    it('requires exactly two targets — first must be a player', () => {
        const s = makeState({
            floating: { player_1: 'WUBCCC', player_2: '' },
            hand: { player_1: [mtgCard('tao', 'together_as_one')], player_2: [] },
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')], player_1: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tao', targets: ['bear', 'player_2'] }).error).toBeTruthy();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tao', targets: ['player_2'] }).error).toBeTruthy();
    });
});
