import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Island — basic land, taps for U', () => {
    it('produces U when tapped, and cannot be tapped twice', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('isl', 'island'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('U');
        expect(s.fields.battlefield.player_1![0]!.counters!.tapped).toBe(true);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl' }).error).toMatch(/already tapped/i);
    });
});
