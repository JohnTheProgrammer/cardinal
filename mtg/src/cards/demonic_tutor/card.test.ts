// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Demonic Tutor — search your library for a card, to hand, then shuffle', () => {
    it('fetches ANY card (unrestricted), landing it in hand', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            deck: { player_1: [mtgCard('junk', 'island'), mtgCard('bomb', 'demonic_tutor')], player_2: [] },
            hand: { player_1: [mtgCard('dt', 'demonic_tutor')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → search choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('demonic_tutor_search');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bomb' } }).state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'bomb')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'bomb')).toBe(false);
    });

    it('declining is legal when the library is empty (totality)', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            deck: { player_1: [], player_2: [] },
            hand: { player_1: [mtgCard('dt', 'demonic_tutor')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(res.error).toBeUndefined();
    });
});
