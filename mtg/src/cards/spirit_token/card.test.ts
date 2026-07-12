// Per-card oracle test, co-located with the card def. Minted by
// phantom_interference's {3} mode — the 2/2 white flying Spirit.
import { makeState, readyCreature, calculatePower, calculateToughness, hasKeyword, currentSubtypes, instanceColors } from '../../tests/harness.js';

describe('Spirit token — 2/2 white flying (Phantom Interference)', () => {
    it('is a 2/2 white Spirit with flying', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('sp', 'spirit_token')], player_2: [] } });
        const sp = s.fields.battlefield.player_1!.find(c => c.id === 'sp')!;
        expect(currentSubtypes(s, sp as Parameters<typeof currentSubtypes>[1])).toEqual(['Spirit']);
        expect(calculatePower(s, sp as Parameters<typeof calculatePower>[1])).toBe(2);
        expect(calculateToughness(s, sp as Parameters<typeof calculateToughness>[1])).toBe(2);
        expect(hasKeyword(s, sp as Parameters<typeof hasKeyword>[1], 'flying')).toBe(true);
        // DIVERGENCE (fixed): the def was missing colors: ['W'] (an uncolored
        // token) despite the oracle-minting card printing "2/2 WHITE Spirit".
        expect(instanceColors(sp)).toEqual(['W']);
    });
});
