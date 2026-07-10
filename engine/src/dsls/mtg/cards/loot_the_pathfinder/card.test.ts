import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Loot, the Pathfinder — double strike/vigilance/haste; three exhaust abilities', () => {
    it('exhaust — {U}, {T}: draw three cards (once ever)', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('loot', 'loot_the_pathfinder'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'loot', abilityKey: 'insight' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.hand.player_1).toHaveLength(3);
        // Exhaust: cannot be activated again this game.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'loot', abilityKey: 'insight' }).error).toBeDefined();
    });

    it('exhaust — {R}, {T}: 3 damage to any target (once ever)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [{ ...mtgCard('loot', 'loot_the_pathfinder'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'loot', abilityKey: 'blast', targets: ['player_2'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.counters.health.player_2).toBe(17);
    });

    it('exhaust — {G}, {T}: Add three mana of one color (once ever, shared surge group with the other exhaust modes)', () => {
        const s = makeState({
            floating: { player_1: 'G', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('loot', 'loot_the_pathfinder'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'loot', abilityKey: 'surge_u' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('UUU');
    });
});
