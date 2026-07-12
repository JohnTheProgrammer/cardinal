// Per-card oracle test, co-located with the card def.
// Oracle: Legendary Land — "Each land is a Swamp in addition to its other
// land types." (CR 305.6: gaining a basic land type grants the INTRINSIC
// mana ability of that type, regardless of other printed text.)
//
// Urborg's "swampify" static modifier is registered as an effect row by
// registerPrintedAbilities on real entry — a hand-built board never runs
// that pipeline, so the row is seeded manually here (the aura's own
// matchTarget selects targets live; no targetId needed — mirrors the
// registerEntityEffects shape for an `aura: true` modifier).
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

const withSwampify = (s: MState, urborgId: string): MState => ({
    ...s,
    effects: [...(s.effects ?? []), {
        instanceId: `swampify_${urborgId}`, sourceInstanceId: urborgId, sourceTemplateId: 'urborg_tomb_of_yawgmoth',
        kind: 'modifier', key: 'swampify', order: 0,
    }],
} as MState);

describe('Urborg, Tomb of Yawgmoth', () => {
    it("makes an opponent's Plains a Swamp too, tappable for {B} via the intrinsic Swamp ability, while it still taps for {W}", () => {
        let s = makeState({
            priority: 'player_2',
            battlefield: {
                player_1: [{ ...mtgCard('urborg', 'urborg_tomb_of_yawgmoth'), counters: { tapped: false } }],
                player_2: [{ ...mtgCard('pl', 'plains'), counters: { tapped: false } }],
            },
        });
        s = withSwampify(s, 'urborg');

        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'pl' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_2).toBe('W'); // still taps for its own color

        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'pl', abilityKey: 'basic_b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_2).toBe('B'); // gained the Swamp intrinsic {T}: Add {B}
    });

    it('Urborg itself taps for {B} via being a Swamp (its own manaAbilities map is deliberately empty)', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('urborg', 'urborg_tomb_of_yawgmoth'), counters: { tapped: false } }], player_2: [] },
        });
        s = withSwampify(s, 'urborg');
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'urborg', abilityKey: 'basic_b' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('B');
    });

    it("without Urborg's modifier registered, a Mountain has no Swamp intrinsic (control test)", () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('mtn', 'mountain'), counters: { tapped: false } }], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mtn', abilityKey: 'basic_b' });
        expect(r.error).toBeDefined(); // no Urborg in play — Mountain is not also a Swamp
    });
});
