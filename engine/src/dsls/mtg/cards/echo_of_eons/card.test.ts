// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Echo of Eons — each player shuffles hand+graveyard into library, draws 7; Flashback {2}{U}', () => {
    it('shuffles both hands and graveyards into their libraries, then each draws 7', () => {
        const p1Deck = Array.from({ length: 10 }, (_, i) => mtgCard(`p1d${i}`, 'island'));
        const p2Deck = Array.from({ length: 10 }, (_, i) => mtgCard(`p2d${i}`, 'mountain'));
        let s = makeState({
            floating: { player_1: 'CCCCUU', player_2: '' },
            deck: { player_1: p1Deck, player_2: p2Deck },
            hand: { player_1: [mtgCard('eoe', 'echo_of_eons'), mtgCard('h1', 'shock')], player_2: [mtgCard('h2', 'shock')] },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [mtgCard('g2', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eoe' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!).toHaveLength(7);
        expect(s.fields.hand.player_2!).toHaveLength(7);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'g1')).toBe(false); // shuffled away
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'g2')).toBe(false);
        // The old hand card that DIDN'T get drawn back went into the library too.
        expect((s.fields.hand.player_1 || []).some(c => c.id === 'eoe')).toBe(false); // the spell itself is gone (resolved, no flashback recast)
    });

    it('is castable from the graveyard via Flashback {2}{U}, then exiles instead of going to the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('d2', 'mountain')] },
            graveyard: { player_1: [mtgCard('eoe', 'echo_of_eons')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'eoe' }).error).toContain('cannot be cast from your graveyard');
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eoe', method: 'flashback' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.exile.player_1!.some(c => c.id === 'eoe')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'eoe')).toBe(false);
    });
});
