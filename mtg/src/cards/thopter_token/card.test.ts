// Per-card def sanity test for the (blue) Thopter token minted by Thopter
// Foundry ("Create a 1/1 blue Thopter artifact creature token with flying").
// Verified against the MINTING CARD's oracle text, not just this token's
// own minimal oracle.json — see thopter_foundry/card.test.ts for the mint.
import { mtgDsl } from '../../tests/harness.js';

describe('Thopter (blue token, minted by Thopter Foundry)', () => {
    it('is a blue 1/1 flying Artifact Creature — Thopter', () => {
        const def = mtgDsl.cards!['thopter_token']!;
        expect(def.types).toEqual(expect.arrayContaining(['artifact', 'creature']));
        expect(def.subtypes).toEqual(['Thopter']);
        expect(def.power).toBe(1);
        expect(def.toughness).toBe(1);
        expect(def.flying).toBe(true);
        expect(def.colors).toEqual(['U']);
        expect(def.isToken).toBe(true);
    });
});
