// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Entomb — search your library for a card, to graveyard, then shuffle', () => {
    it('fetches ANY card straight to the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            deck: { player_1: [mtgCard('junk', 'island'), mtgCard('bomb', 'hired_claw')], player_2: [] },
            hand: { player_1: [mtgCard('en', 'entomb')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'en' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices[0]!.entityId).toBe('entomb_search');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bomb' } }).state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bomb')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'bomb')).toBe(false);
        expect(s.fields.deck.player_1!.some(c => c.id === 'bomb')).toBe(false);
    });

    it('is mandatory when the library has a card — declining is rejected', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            deck: { player_1: [mtgCard('junk', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('en', 'entomb')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'en' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).error).toBeTruthy();
    });

    it('declining is legal only when the library is empty (totality)', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            deck: { player_1: [], player_2: [] },
            hand: { player_1: [mtgCard('en', 'entomb')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'en' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const decline = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(decline.error).toBeUndefined();
        // Only the spell itself lands in the graveyard (nothing was found).
        expect((decline.state.fields.graveyard.player_1 ?? []).map(c => c.id)).toEqual(['en']);
    });
});
