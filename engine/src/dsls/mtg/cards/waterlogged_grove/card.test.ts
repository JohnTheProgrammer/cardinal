// Per-card oracle test for Waterlogged Grove — a horizon land: "{T}, Pay 1
// life: Add {G} or {U}. {1}, {T}, Sacrifice this land: Draw a card."
import { mtgCard, makeState, act } from '../../tests/harness.js';

const untappedLand = (id: string, tpl: string) => ({ ...mtgCard(id, tpl), counters: { tapped: false } });

describe('Waterlogged Grove — pay-1-life G/U dual + sacrifice to draw', () => {
    it('taps for {G} paying 1 life', () => {
        const s = makeState({ battlefield: { player_1: [untappedLand('wg', 'waterlogged_grove')], player_2: [] } });
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'wg', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
        expect(g.state.counters.health.player_1).toBe(19);
    });

    it('taps for {U} paying 1 life', () => {
        const s = makeState({ battlefield: { player_1: [untappedLand('wg', 'waterlogged_grove')], player_2: [] } });
        const u = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'wg', abilityKey: 'u' });
        expect(u.error).toBeUndefined();
        expect(u.state.counters.floating_mana.player_1).toBe('U');
        expect(u.state.counters.health.player_1).toBe(19);
    });

    it('{1}, {T}, Sacrifice: draws a card', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [untappedLand('wg', 'waterlogged_grove')], player_2: [] },
        });
        const cash = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wg', abilityKey: 'cash' });
        expect(cash.error).toBeUndefined();
        s = cash.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'wg')).toBe(true); // sacrificed as a cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → draw
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });
});
