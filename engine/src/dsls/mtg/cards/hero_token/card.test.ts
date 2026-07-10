// Minted by Astrologian's Planisphere: "create a 1/1 colorless Hero creature
// token, then attach this to it." Exercised end to end here.
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, instanceColors } from '../../tests/harness.js';

describe('Hero token — 1/1 colorless', () => {
    it("Astrologian's Planisphere creates a 1/1 colorless Hero and attaches", () => {
        let s = makeState({
            floating: { player_1: 'CU' },
            hand: { player_1: [mtgCard('ap', 'astrologians_planisphere')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ap' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const hero = s.fields.battlefield.player_1!.find(c => c.entityId === 'hero_token');
        expect(hero).toBeDefined();
        expect(calculatePower(s, hero!)).toBe(1);
        expect(calculateToughness(s, hero!)).toBe(1);
        expect(instanceColors(hero!)).toEqual([]);
        const eq = s.fields.battlefield.player_1!.find(c => c.id === 'ap');
        expect(eq!.counters?.attachedTo).toBe(hero!.id);
    });
});
