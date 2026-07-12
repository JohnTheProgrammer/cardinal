// Per-card oracle test, co-located with the card def. Razorverge Thicket is a
// `fastland(...)` instantiation (GW) — no subtypes of its own (not fetchable
// by basic-land-type fetches), "enters tapped unless you control two or
// fewer other lands", {T}: Add G or W.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe('Razorverge Thicket', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('enters untapped with two or fewer other lands, tapped with three', () => {
        const run = (others: number) => {
            let s = makeState({
                hand: { player_1: [mtgCard('rv', 'razorverge_thicket')], player_2: [] },
                battlefield: { player_1: Array.from({ length: others }, (_, i) => artifact(`l${i}`, 'island')), player_2: [] },
            });
            const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'rv' });
            expect(res.error).toBeUndefined();
            return res.state.fields.battlefield.player_1!.find(c => c.id === 'rv')!.counters?.tapped;
        };
        expect(run(2)).toBe(false);
        expect(run(3)).toBe(true);
    });

    it('taps for G or W (and nothing else)', () => {
        for (const [key, color] of [['g', 'G'], ['w', 'W']] as const) {
            const s = makeState({ battlefield: { player_1: [artifact('rv', 'razorverge_thicket')], player_2: [] } });
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rv', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
        const s = makeState({ battlefield: { player_1: [artifact('rv', 'razorverge_thicket')], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rv', abilityKey: 'b' }).error).toBeDefined();
    });
});
