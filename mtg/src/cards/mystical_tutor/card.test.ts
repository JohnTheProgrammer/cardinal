// Per-card oracle test: Mystical Tutor — search for an instant or sorcery,
// reveal it, shuffle, then put it ON TOP of the library — NOT into hand (a
// common mistuning for tutors). Also checks the type restriction is enforced.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

describe('Mystical Tutor', () => {
    it('puts the found instant/sorcery on top of the library, not into hand', () => {
        let s = makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('mt', 'mystical_tutor')] },
            deck: {
                player_1: [
                    mtgCard('bear', 'grizzly_bears'), // creature — should not match
                    mtgCard('bolt', 'lightning_bolt'), // instant — the target
                    mtgCard('isl', 'island'),
                ],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mt' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves -> posts the search choice

        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bear' } });
        expect(bad.error).toBeTruthy(); // a creature does not match instant/sorcery

        const good = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bolt' } });
        expect(good.error).toBeUndefined();
        s = good.state;
        expect(s.fields.deck.player_1![0]!.id).toBe('bolt'); // on top of the library
        expect(s.fields.hand.player_1!.some(c => c.id === 'bolt')).toBe(false); // NOT in hand
    });

    it('also matches SORCERY cards, not just instants — "an instant or sorcery card"', () => {
        let s = makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('mt', 'mystical_tutor')] },
            deck: {
                player_1: [
                    mtgCard('bear', 'grizzly_bears'), // creature — should not match
                    mtgCard('duress', 'duress'), // sorcery — the target
                ],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mt' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves -> posts the search choice

        const good = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'duress' } });
        expect(good.error).toBeUndefined();
        s = good.state;
        expect(s.fields.deck.player_1![0]!.id).toBe('duress'); // on top
    });

    // Totality law (spec §9): every search choice needs a satisfiable decline
    // arm. Declining still shuffles (per oracle: "reveal it, then shuffle and
    // put that card on top" — the shuffle happens regardless of the find),
    // and the library's card count/contents must be unchanged.
    it('can decline the search (cardId: null) — still legal, library count unchanged', () => {
        let s = makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('mt', 'mystical_tutor')] },
            deck: { player_1: [mtgCard('bear', 'grizzly_bears'), mtgCard('isl', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mt' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves -> posts the search choice

        const decline = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(decline.error).toBeUndefined();
        s = decline.state;
        expect(s.fields.deck.player_1!).toHaveLength(2); // nothing lost or added
        expect(s.fields.hand.player_1!).toHaveLength(0); // still no card delivered to hand
    });
});
