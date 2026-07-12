// Per-card oracle test, co-located with the card def.
// Oracle: "Each player shuffles their hand and graveyard into their library,
// then draws seven cards." Per the card.ts comment (Gatherer 2004-10-04
// ruling), Timetwister itself is on the stack during resolution — never in
// hand/graveyard to be swept — so it lands in its OWN fresh graveyard
// afterwards, not shuffled into the library.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Timetwister', () => {
    it('both players shuffle hand+graveyard into library and draw 7; Timetwister itself ends in the caster\'s graveyard, not the library', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            hand: {
                player_1: [mtgCard('tt', 'timetwister'), mtgCard('a1', 'island'), mtgCard('a2', 'island')],
                player_2: [mtgCard('b1', 'mountain'), mtgCard('b2', 'mountain')],
            },
            graveyard: {
                player_1: [mtgCard('gy1', 'island')],
                player_2: [mtgCard('gy2', 'mountain')],
            },
            deck: {
                player_1: Array.from({ length: 8 }, (_, i) => mtgCard(`d1_${i}`, 'island')),
                player_2: Array.from({ length: 8 }, (_, i) => mtgCard(`d2_${i}`, 'mountain')),
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tt' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);

        expect(s.fields.hand.player_1).toHaveLength(7);
        expect(s.fields.hand.player_2).toHaveLength(7);

        // Timetwister itself: in the caster's graveyard, not the library or hand.
        expect((s.fields.graveyard.player_1 || []).map(c => c.id)).toContain('tt');
        expect((s.fields.deck.player_1 || []).some(c => c.id === 'tt')).toBe(false);
        expect((s.fields.hand.player_1 || []).some(c => c.id === 'tt')).toBe(false);

        // Every other pre-cast hand/graveyard card ended up in hand or library —
        // the old graveyard is empty except for Timetwister itself.
        for (const id of ['a1', 'a2', 'gy1']) {
            const inHand = s.fields.hand.player_1!.some(c => c.id === id);
            const inDeck = s.fields.deck.player_1!.some(c => c.id === id);
            expect(inHand || inDeck).toBe(true);
        }
        expect((s.fields.graveyard.player_1 || []).filter(c => c.id !== 'tt')).toHaveLength(0);

        for (const id of ['b1', 'b2', 'gy2']) {
            const inHand = s.fields.hand.player_2!.some(c => c.id === id);
            const inDeck = s.fields.deck.player_2!.some(c => c.id === id);
            expect(inHand || inDeck).toBe(true);
        }
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);
    });
});
