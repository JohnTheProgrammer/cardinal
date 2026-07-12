// Per-card oracle test, co-located with the card def.
// Oracle: "{T}: Add {U} for each artifact you control." Mirrors Gaea's
// Cradle's own creature-counting test (gaeas_cradle/card.test.ts).
import { mtgCard, makeState, act } from '../../tests/harness.js';

describe("Tolarian Academy — {T}: Add {U} for each artifact you control", () => {
    it('produces zero mana with no artifacts', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('ta', 'tolarian_academy'), counters: { tapped: false } }], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ta' });
        // 0 mana isn't a valid tap-for-nothing option, but if it is offered it
        // must add zero U. Either way, no U should ever appear.
        if (!res.error) expect(res.state.counters.floating_mana.player_1).toBe('');
    });

    it('produces U for each artifact you control (3 artifacts -> UUU)', () => {
        const s = makeState({
            battlefield: {
                player_1: [
                    { ...mtgCard('ta', 'tolarian_academy'), counters: { tapped: false } },
                    { ...mtgCard('sr1', 'sol_ring'), counters: {} },
                    { ...mtgCard('sr2', 'sol_ring'), counters: {} },
                    { ...mtgCard('sr3', 'sol_ring'), counters: {} },
                ],
                player_2: [],
            },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ta' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('UUU');
    });

    it("counts only the controller's own artifacts, not the opponent's (and the Academy itself is a land, not an artifact)", () => {
        const s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('ta', 'tolarian_academy'), counters: { tapped: false } }, { ...mtgCard('sr1', 'sol_ring'), counters: {} }],
                player_2: [{ ...mtgCard('sr2', 'sol_ring'), counters: {} }],
            },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ta' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('U'); // just p1's one Sol Ring
    });
});
