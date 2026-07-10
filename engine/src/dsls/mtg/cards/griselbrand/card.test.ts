import { MState, mtgCard, makeState, readyCreature, act, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Griselbrand', () => {
    it('is a 7/7 flying lifelink', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('gr', 'griselbrand')], player_2: [] } });
        const gr = s.fields.battlefield.player_1!.find(c => c.id === 'gr')!;
        expect(calculatePower(s, gr)).toBe(7);
        expect(calculateToughness(s, gr)).toBe(7);
        expect(hasKeyword(s, gr, 'flying')).toBe(true);
        expect(hasKeyword(s, gr, 'lifelink')).toBe(true);
    });

    it('Pay 7 life: draw seven cards', () => {
        let s = makeState({
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [readyCreature('gr', 'griselbrand')], player_2: [] },
            deck: { player_1: Array.from({ length: 7 }, (_, i) => mtgCard(`d${i}`, 'island')), player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gr', abilityKey: 'feast' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.counters.health.player_1).toBe(13); // paid 7 life
        expect(s.fields.hand.player_1).toHaveLength(7);
    });

    it('cannot pay 7 life with only 6 life remaining', () => {
        const s = makeState({
            health: { player_1: 6, player_2: 20 },
            battlefield: { player_1: [readyCreature('gr', 'griselbrand')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gr', abilityKey: 'feast' }).error).toBeDefined();
    });
});
