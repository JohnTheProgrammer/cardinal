// Per-card oracle test, co-located with the card def.
// Oracle: Land — Plains Island. "({T}: Add {W} or {U}.)" Untapped dual.
import { makeState, mtgCard, act, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

describe('Tundra — Plains Island, untapped dual, taps for W or U', () => {
    it('has the Plains and Island basic land subtypes (fetchable)', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('tu', 'tundra'), counters: { tapped: false } } as MtgCardInstance], player_2: [] } });
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'tu')!;
        expect(currentSubtypes(s, land).sort()).toEqual(['Island', 'Plains']);
    });

    it('enters untapped from PLAY_LAND and taps for both W and U', () => {
        let s = makeState({ hand: { player_1: [mtgCard('tu', 'tundra')], player_2: [] } });
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tu' });
        expect(played.error).toBeUndefined();
        s = played.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tu')!.counters?.tapped).toBeFalsy();
        for (const [key, color] of [['w', 'W'], ['u', 'U']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tu', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });
});
