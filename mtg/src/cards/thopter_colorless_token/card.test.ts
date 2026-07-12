// Per-card def sanity test for the colorless Thopter token (minted by
// Retrofitter Foundry, outside this batch). Verifies the token's own
// characteristics are internally consistent with its oracle.json
// ("Artifact Creature — Thopter", "Flying"): colorless, 1/1, flying.
import { mtgDsl } from '../../tests/harness.js';

describe('Thopter (colorless token)', () => {
    it('is a colorless 1/1 flying Artifact Creature — Thopton', () => {
        const def = mtgDsl.cards!['thopter_colorless_token']!;
        expect(def.types).toEqual(expect.arrayContaining(['artifact', 'creature']));
        expect(def.subtypes).toEqual(['Thopter']);
        expect(def.power).toBe(1);
        expect(def.toughness).toBe(1);
        expect(def.flying).toBe(true);
        expect(def.colors).toEqual([]);
        expect(def.isToken).toBe(true);
    });
});
