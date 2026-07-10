// Per-card oracle test for Worldspine Wurm — "Trample. When this creature
// dies, create three 5/5 green Wurm creature tokens with trample. When
// Worldspine Wurm is put into a graveyard from anywhere, shuffle it into its
// owner's library." handleDeath mints the tokens; shuffleBackToLibrary
// redirects the grave-bound move to the library (it never reaches the yard).
import { mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe('Worldspine Wurm — dies → three Wurm tokens, then shuffles home', () => {
    it('is a 15/15 with trample', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('ww', 'worldspine_wurm')], player_2: [] } });
        const ww = s.fields.battlefield.player_1!.find(c => c.id === 'ww')!;
        expect(calculatePower(s, ww)).toBe(15);
        expect(calculateToughness(s, ww)).toBe(15);
        expect(hasKeyword(s, ww, 'trample')).toBe(true);
    });

    it('dying makes three 5/5 green trample Wurms and shuffles Worldspine into its library (not the graveyard)', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' }, // Day of Judgment {2}{W}{W}
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [readyCreature('ww', 'worldspine_wurm')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);

        const wurms = s.fields.battlefield.player_1!.filter(c => c.entityId === 'wurm_token');
        expect(wurms).toHaveLength(3);
        const w0 = wurms[0] as MtgCardInstance;
        expect(calculatePower(s, w0)).toBe(5);
        expect(calculateToughness(s, w0)).toBe(5);
        expect(hasKeyword(s, w0, 'trample')).toBe(true);
        // Worldspine went home to the library, NOT the graveyard.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ww')).toBe(false);
        expect(s.fields.deck.player_1!.some(c => c.id === 'ww')).toBe(true);
    });
});
