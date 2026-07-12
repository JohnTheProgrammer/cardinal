// Per-card oracle test, co-located with the card def.
// Oracle: Land — Forest Island. "({T}: Add {G} or {U}.)" Untapped dual.
import { makeState, mtgCard, act, currentSubtypes, instanceColors, MtgCardInstance } from '../../tests/harness.js';

describe('Tropical Island — Forest Island, untapped dual, taps for G or U', () => {
    it('has the Forest and Island basic land subtypes (fetchable) and no inherent color', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('ti', 'tropical_island'), counters: { tapped: false } } as MtgCardInstance], player_2: [] } });
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'ti')!;
        expect(currentSubtypes(s, land).sort()).toEqual(['Forest', 'Island']);
        expect(instanceColors(land)).toEqual([]); // lands are colorless
    });

    it('enters untapped from PLAY_LAND and taps for both G and U', () => {
        let s = makeState({ hand: { player_1: [mtgCard('ti', 'tropical_island')], player_2: [] } });
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ti' });
        expect(played.error).toBeUndefined();
        s = played.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ti')!.counters?.tapped).toBeFalsy();
        // Each check activates from the SAME untapped base state (mirrors the
        // jetmirs_garden pattern) — never re-assigning `s`, since activating
        // taps the land and a second activation on a tapped land would fail.
        for (const [key, color] of [['g', 'G'], ['u', 'U']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ti', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });
});
