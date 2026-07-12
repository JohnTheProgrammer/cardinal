// Per-card oracle test, co-located with the card def.
// Oracle: token "Spirit" — Creature — Spirit, "Flying" (Doomed Traveler's
// afterlife: a 1/1 WHITE Spirit with flying, per doomed_traveler's oracle
// text "create a 1/1 white Spirit creature token with flying").
import { makeState, mtgCard, readyCreature, calculatePower, calculateToughness, hasKeyword, instanceColors, currentSubtypes } from '../../tests/harness.js';

describe('traveler_spirit token — 1/1 white Spirit with flying', () => {
    it('is a 1/1 with flying', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('sp', 'traveler_spirit')], player_2: [] } });
        const sp = s.fields.battlefield.player_1!.find(c => c.id === 'sp')!;
        expect(calculatePower(s, sp)).toBe(1);
        expect(calculateToughness(s, sp)).toBe(1);
        expect(hasKeyword(s, sp, 'flying')).toBe(true);
    });

    it('is white and has the Spirit subtype', () => {
        // REGRESSION: the def previously carried no `colors` field, and with
        // no manaCost to derive color from (it's a token), cardColors fell
        // back to [] — silently colorless, diverging from the oracle ("1/1
        // white Spirit") and its sibling spirit_token (which sets colors:
        // ['W']). Fixed by stamping colors: ['W'] on the def.
        const sp = { ...mtgCard('sp', 'traveler_spirit') };
        expect(instanceColors(sp)).toEqual(['W']);
        const s = makeState({ battlefield: { player_1: [readyCreature('sp2', 'traveler_spirit')], player_2: [] } });
        const inst = s.fields.battlefield.player_1!.find(c => c.id === 'sp2')!;
        expect(currentSubtypes(s, inst)).toEqual(['Spirit']);
    });
});
