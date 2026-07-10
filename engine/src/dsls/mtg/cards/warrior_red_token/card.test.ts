// Per-card oracle test for the Warrior token — a 1/1 red Warrior (empty oracle
// text; a vanilla token). Verified against its printed characteristics.
import { makeState, readyCreature, calculatePower, calculateToughness, instanceColors, currentSubtypes } from '../../tests/harness.js';

describe('Warrior token — 1/1 red Warrior', () => {
    it('is a 1/1 red creature with the Warrior subtype', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('w', 'warrior_red_token')], player_2: [] } });
        const w = s.fields.battlefield.player_1!.find(c => c.id === 'w')!;
        expect(calculatePower(s, w)).toBe(1);
        expect(calculateToughness(s, w)).toBe(1);
        expect(instanceColors(w)).toEqual(['R']);
        expect(currentSubtypes(s, w)).toContain('Warrior');
    });
});
