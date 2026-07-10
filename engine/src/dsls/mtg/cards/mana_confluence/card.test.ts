import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Mana Confluence — any color, pay 1 life', () => {
    it('taps for any of the five colors and costs 1 life each activation', () => {
        let s = makeState({
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [{ ...mtgCard('conf', 'mana_confluence'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'conf', abilityKey: 'b' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('B');
        expect(s.counters.health.player_1).toBe(19);
        expect(s.fields.battlefield.player_1![0]!.counters!.tapped).toBe(true);
    });

    it('a different color option produces that color', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('conf', 'mana_confluence'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'conf', abilityKey: 'g' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('G');
    });
});
