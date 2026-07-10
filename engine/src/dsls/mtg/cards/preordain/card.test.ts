// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Preordain — Scry 2, then draw a card', () => {
    it('scries the top two (one to the bottom, one kept on top), then draws that top card', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'mountain'), mtgCard('c', 'plains')], player_2: [] },
            hand: { player_1: [mtgCard('pre', 'preordain')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pre' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → scry choice posts
        expect(s.fields.pending_choices[0]!.entityId).toBe('preordain_scry');
        // A partial answer (missing card b) is rejected — must partition BOTH scried cards.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toTop: ['a'], toBottom: [] } }).error).toContain('partition');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toTop: ['b'], toBottom: ['a'] } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['b']); // b kept on top, then drawn
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['c', 'a']); // a bottomed under c
    });

    it('scrying with an empty library still resolves the draw step cleanly (no crash on an empty deck)', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [], player_2: [] },
            hand: { player_1: [mtgCard('pre', 'preordain')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pre' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const resolve = act(s, 'EXCHANGE_PRIORITY', 'player_2');
        expect(resolve.error).toBeUndefined();
    });
});
