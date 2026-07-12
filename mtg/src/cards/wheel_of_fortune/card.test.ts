// Per-card oracle test for Wheel of Fortune — "Each player discards their
// hand, then draws seven cards." A symmetric one-shot: BOTH players' discards
// happen in one resolution batch (the simultaneity path).
import { mtgCard, makeState, act } from '../../tests/harness.js';

const deckOf = (prefix: string, tpl: string, n: number) =>
    Array.from({ length: n }, (_, i) => mtgCard(`${prefix}${i}`, tpl));

describe('Wheel of Fortune — each player discards their hand, then draws seven', () => {
    it('BATCHED: both players discard their hands and draw 7 in one resolution', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' }, // {2}{R}
            hand: {
                player_1: [mtgCard('wheel', 'wheel_of_fortune'), mtgCard('a1', 'island')],
                player_2: [mtgCard('b1', 'mountain'), mtgCard('b2', 'mountain')],
            },
            deck: { player_1: deckOf('p', 'island', 8), player_2: deckOf('q', 'mountain', 8) },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wheel' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves

        // Both drew a fresh 7.
        expect(s.fields.hand.player_1).toHaveLength(7);
        expect(s.fields.hand.player_2).toHaveLength(7);
        // The pre-wheel hands were discarded into each player's graveyard.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'a1')).toBe(true);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(expect.arrayContaining(['b1', 'b2']));
        // Wheel itself resolved to its owner's graveyard.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'wheel')).toBe(true);
    });
});
