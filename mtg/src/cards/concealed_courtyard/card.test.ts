// Per-card oracle test, co-located with the card def. Factory-built via
// fastland('concealed_courtyard', ..., ['W', 'B']).
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Concealed Courtyard — fastland (W/B)', () => {
    const run = (others: number) => {
        const s = makeState({
            hand: { player_1: [mtgCard('cc', 'concealed_courtyard')], player_2: [] },
            battlefield: { player_1: Array.from({ length: others }, (_, i) => ({ ...mtgCard(`l${i}`, 'island'), counters: {} })), player_2: [] },
        });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'cc' });
        return res.state.fields.battlefield.player_1!.find(c => c.id === 'cc')!.counters?.tapped;
    };

    it('enters untapped with two or fewer other lands', () => {
        expect(run(2)).toBe(false);
    });

    it('enters tapped with three or more other lands', () => {
        expect(run(3)).toBe(true);
    });

    it('taps for W or B', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('cc', 'concealed_courtyard'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cc', abilityKey: 'b' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('B');
    });
});
