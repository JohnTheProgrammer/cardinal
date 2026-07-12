// Per-card oracle test, co-located with the card def. Factory-built via
// fastland('darkslick_shores', ..., ['U', 'B']).
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Darkslick Shores — fastland (U/B)', () => {
    const run = (others: number) => {
        const s = makeState({
            hand: { player_1: [mtgCard('ds', 'darkslick_shores')], player_2: [] },
            battlefield: { player_1: Array.from({ length: others }, (_, i) => ({ ...mtgCard(`l${i}`, 'island'), counters: {} })), player_2: [] },
        });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ds' });
        return res.state.fields.battlefield.player_1!.find(c => c.id === 'ds')!.counters?.tapped;
    };

    it('enters untapped with two or fewer other lands', () => {
        expect(run(2)).toBe(false);
    });

    it('enters tapped with three or more other lands', () => {
        expect(run(3)).toBe(true);
    });

    it('taps for U or B', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('ds', 'darkslick_shores'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ds', abilityKey: 'u' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('U');
    });
});
