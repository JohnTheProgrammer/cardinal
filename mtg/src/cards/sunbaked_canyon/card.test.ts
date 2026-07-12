import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Sunbaked Canyon', () => {
    it('taps and pays 1 life to add R or W', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('sc', 'sunbaked_canyon'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sc', abilityKey: 'r' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('R');
        expect(res.state.counters.health.player_1).toBe(19);
    });

    it('pays {1} and sacrifices itself to draw a card', () => {
        let s = makeState({
            floating: { player_1: '1', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('sc', 'sunbaked_canyon'), counters: { tapped: false } }], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sc', abilityKey: 'cash' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolve the ability off the stack
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sc')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sc')).toBe(true);
    });

    it('cannot sacrifice to draw without paying the {1}', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('sc', 'sunbaked_canyon'), counters: { tapped: false } }], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sc', abilityKey: 'cash' });
        expect(res.error).toBeDefined();
    });
});
