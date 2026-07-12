import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Food token', () => {
    it('{2}, {T}, Sacrifice: gain 3 life', () => {
        let s = makeState({
            floating: { player_1: 'CC' },
            health: { player_1: 15, player_2: 20 },
            battlefield: { player_1: [{ ...mtgCard('food', 'food_token'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'food', abilityKey: 'eat' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'food')).toBe(false); // sacrificed as the cost
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(18);
    });

    it('cannot be activated without {2} mana available', () => {
        const s = makeState({
            floating: { player_1: '' },
            battlefield: { player_1: [{ ...mtgCard('food', 'food_token'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'food', abilityKey: 'eat' }).error).toBeDefined();
    });
});
