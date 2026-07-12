import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Inspiring Vantage — fastland: untapped with ≤2 other lands, tapped with 3+; taps for R or W', () => {
    const run = (others: number) => {
        let s = makeState({
            hand: { player_1: [mtgCard('van', 'inspiring_vantage')], player_2: [] },
            battlefield: { player_1: Array.from({ length: others }, (_, i) => ({ ...mtgCard(`l${i}`, 'island'), counters: {} })), player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'van' }).state;
        return s.fields.battlefield.player_1!.find(c => c.id === 'van')!.counters?.tapped;
    };

    it('enters untapped with two or fewer other lands, tapped with three or more', () => {
        expect(run(0)).toBe(false);
        expect(run(2)).toBe(false);
        expect(run(3)).toBe(true);
    });

    it('taps for R or W once untapped', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('van', 'inspiring_vantage'), counters: { tapped: false } }], player_2: [] },
        });
        for (const [key, color] of [['r', 'R'], ['w', 'W']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'van', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });
});
