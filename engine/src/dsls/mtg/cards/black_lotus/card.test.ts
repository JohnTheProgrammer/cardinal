import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Black Lotus — {T}, sacrifice: add three mana of any one color', () => {
    it('adds three mana of the chosen color and sacrifices itself', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('lotus', 'black_lotus'), counters: { tapped: false } }], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lotus', abilityKey: 'g' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('GGG');
        expect(res.state.fields.battlefield.player_1!.some(c => c.id === 'lotus')).toBe(false);
        expect(res.state.fields.graveyard.player_1!.some(c => c.id === 'lotus')).toBe(true);
    });

    it('offers all five colors, each producing three of that color', () => {
        for (const [key, color] of [['w', 'W'], ['u', 'U'], ['b', 'B'], ['r', 'R']] as const) {
            const s = makeState({ battlefield: { player_1: [{ ...mtgCard('lotus', 'black_lotus'), counters: { tapped: false } }], player_2: [] } });
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lotus', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color.repeat(3));
        }
    });
});
