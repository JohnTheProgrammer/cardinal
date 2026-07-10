import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe("Bolas's Citadel — cast off the top of your library paying life, and the sacrifice-ten tribute", () => {
    it('casts the top card of the library, paying life equal to its mana value instead of mana', () => {
        let s = makeState({
            health: { player_1: 20, player_2: 20 },
            deck: { player_1: [mtgCard('top', 'hired_claw'), mtgCard('next', 'island')], player_2: [] }, // hired_claw MV 1
            battlefield: { player_1: [{ ...mtgCard('cit', 'bolass_citadel'), counters: {} }], player_2: [] },
        });
        // Only the TOP card of the library is castable this way.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'next', method: 'citadel' }).error).toMatch(/top card/i);
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'top', method: 'citadel' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(19); // paid life == MV 1, no mana spent
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'top')).toBe(true);
    });

    it('{T}, sacrifice ten nonland permanents: each opponent loses 10 life', () => {
        const nonlands = Array.from({ length: 10 }, (_, i) => readyCreature(`n${i}`, 'hired_claw'));
        let s = makeState({
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [{ ...mtgCard('cit', 'bolass_citadel'), counters: { tapped: false } }, ...nonlands], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cit', abilityKey: 'tribute', payment: { sacrifice: nonlands.map(c => c.id) } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'hired_claw')).toHaveLength(0); // all ten sacrificed
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.counters.health.player_2).toBe(10);
    });
});
