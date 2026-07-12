import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Forest — basic land, taps for G', () => {
    it('taps for {G}', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('f', 'forest'), counters: { tapped: false } }], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'f' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('G');
        expect(res.state.fields.battlefield.player_1!.find(c => c.id === 'f')!.counters?.tapped).toBe(true);
    });
});
