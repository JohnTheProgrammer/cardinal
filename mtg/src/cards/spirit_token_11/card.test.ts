// Per-card oracle test, co-located with the card def. Minted by
// Lingering Souls (2x) and Staff of the Storyteller — the 1/1 white flying Spirit.
import { makeState, readyCreature, calculatePower, calculateToughness, hasKeyword, currentSubtypes, instanceColors } from '../../tests/harness.js';

describe('Spirit token (1/1) — white flying (Lingering Souls)', () => {
    it('is a 1/1 white Spirit with flying', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('sp', 'spirit_token_11')], player_2: [] } });
        const sp = s.fields.battlefield.player_1!.find(c => c.id === 'sp')!;
        expect(currentSubtypes(s, sp as Parameters<typeof currentSubtypes>[1])).toEqual(['Spirit']);
        expect(calculatePower(s, sp as Parameters<typeof calculatePower>[1])).toBe(1);
        expect(calculateToughness(s, sp as Parameters<typeof calculateToughness>[1])).toBe(1);
        expect(hasKeyword(s, sp as Parameters<typeof hasKeyword>[1], 'flying')).toBe(true);
        expect(instanceColors(sp)).toEqual(['W']);
    });
});
