// Per-card oracle test, co-located with the card def.
// Oracle: Sorcery {7}{U}. Delve (each card exiled from your graveyard while
// casting this spell pays for {1}). Draw three cards.
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Treasure Cruise — {7}{U} Delve, draw three cards', () => {
    const gyCards = (n: number, prefix = 'g') =>
        Array.from({ length: n }, (_, i) => mtgCard(`${prefix}${i}`, 'island'));

    it('delving 3 cards reduces the generic cost from {7} to {4}; the delved cards leave the graveyard', () => {
        let s: MState = makeState({
            floating: { player_1: 'CCCCU', player_2: '' }, // {4} generic + {U} — the reduced cost
            hand: { player_1: [mtgCard('tc', 'treasure_cruise')], player_2: [] },
            graveyard: { player_1: gyCards(3), player_2: [] },
            deck: { player_1: gyCards(3, 'd'), player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'tc', payment: { exileFromGraveyard: ['g0', 'g1', 'g2'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // The delved cards are gone from the graveyard immediately (cost, not effect).
        expect(s.fields.graveyard.player_1!).toHaveLength(0);
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['g0', 'g1', 'g2']);
        expect(s.counters.floating_mana.player_1).toBe(''); // fully spent
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.hand.player_1!).toHaveLength(3); // drew three cards
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'tc')).toBe(true); // sorcery → GY after resolving
    });

    it('delve is capped at the generic portion ({7}) — cannot exile more than that even with excess graveyard cards', () => {
        let s: MState = makeState({
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('tc', 'treasure_cruise')], player_2: [] },
            graveyard: { player_1: gyCards(8), player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'tc', payment: { exileFromGraveyard: ['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7'] }, // 8 > generic {7}
        });
        expect(cast.error).toMatch(/delve/i);
    });

    it('fully delving the generic {7} still requires the {U} pip to be paid separately', () => {
        let s: MState = makeState({
            floating: { player_1: '', player_2: '' }, // no mana at all, not even for {U}
            hand: { player_1: [mtgCard('tc', 'treasure_cruise')], player_2: [] },
            graveyard: { player_1: gyCards(7), player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'tc', payment: { exileFromGraveyard: ['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6'] },
        });
        expect(cast.error).toBeDefined(); // {U} still owed, no blue source available
    });

    it('drawing three cards resolves cleanly with no delve at all (full {7}{U} paid in mana)', () => {
        let s: MState = makeState({
            floating: { player_1: 'CCCCCCCU', player_2: '' },
            hand: { player_1: [mtgCard('tc', 'treasure_cruise')], player_2: [] },
            deck: { player_1: gyCards(3, 'd'), player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tc' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.hand.player_1!).toHaveLength(3);
        expect(s.fields.deck.player_1!).toHaveLength(0);
    });
});
