// Per-card oracle test for the Wurm token — a 5/5 green Wurm with trample
// (empty oracle text; a vanilla token). Cross-verified against its minting
// card Worldspine Wurm ("three 5/5 green Wurm creature tokens with trample").
import { makeState, readyCreature, calculatePower, calculateToughness, instanceColors, currentSubtypes, hasKeyword } from '../../tests/harness.js';

describe('Wurm token — 5/5 green Wurm with trample', () => {
    it('is a 5/5 green Wurm with trample', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('wu', 'wurm_token')], player_2: [] } });
        const wu = s.fields.battlefield.player_1!.find(c => c.id === 'wu')!;
        expect(calculatePower(s, wu)).toBe(5);
        expect(calculateToughness(s, wu)).toBe(5);
        expect(instanceColors(wu)).toEqual(['G']);
        expect(currentSubtypes(s, wu)).toContain('Wurm');
        expect(hasKeyword(s, wu, 'trample')).toBe(true);
    });
});
