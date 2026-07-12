import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Horizon Canopy', () => {
    it('{T}, Pay 1 life: Add {G} or {W}', () => {
        const s = makeState({
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [{ ...mtgCard('hc', 'horizon_canopy'), counters: { tapped: false } }], player_2: [] },
        });
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'hc', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
        expect(g.state.counters.health.player_1).toBe(19); // paid 1 life
    });

    it('{1}, {T}, Sacrifice: Draw a card', () => {
        let s = makeState({
            floating: { player_1: 'C' },
            battlefield: { player_1: [{ ...mtgCard('hc', 'horizon_canopy'), counters: { tapped: false } }], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'hc', abilityKey: 'cash' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'hc')).toBe(false); // sacrificed as the cost
        s = drainStack(s);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });
});
