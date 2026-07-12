// Per-card oracle test for Lórien Revealed: two independent modes — cast for
// {3}{U}{U} to draw three cards, OR Islandcycling {1} (discard from hand,
// search library for an Island, reveal, put into hand, shuffle — no draw).
// Oracle carries no "when you cycle this" rider, so cycling should trigger
// ONLY the search, nothing else. Reference cycling pattern: eagles_of_the_north.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

describe('Lórien Revealed — cast draws three; Islandcycling {1} searches for an Island instead', () => {
    it('cast mode: {3}{U}{U} draws exactly three cards', () => {
        let s: MState = makeState({
            floating: { player_1: 'CCCUU', player_2: '' },
            hand: { player_1: [mtgCard('lr', 'lorien_revealed')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lr' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.hand.player_1!).toHaveLength(3);
        expect(s.fields.deck.player_1!).toHaveLength(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'lr')).toBe(true); // sorcery goes to GY, not exiled
    });

    it('Islandcycling {1}: discards Lórien Revealed, searches for an Island (not a generic draw), then shuffles', () => {
        let s: MState = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('lr', 'lorien_revealed')], player_2: [] },
            deck: { player_1: [mtgCard('spell', 'shock'), mtgCard('isle', 'island')], player_2: [] },
        });
        const cycle = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'lr' });
        expect(cycle.error).toBeUndefined();
        s = cycle.state;
        // The card is discarded as part of the cost — immediately in the GY,
        // even before the search ability resolves.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'lr')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'lr')).toBe(false);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the search ability resolves → posts the search choice
        // A non-Island in the library is rejected by the search.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'spell' } }).error).toMatch(/does not match|island/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isle' } }).state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'isle')).toBe(true);
        // No draw happened — hand has ONLY the found Island (the discarded
        // Lórien Revealed is gone, and no extra card was drawn).
        expect(s.fields.hand.player_1!).toHaveLength(1);
    });
});
