// Per-card oracle test, co-located with the card def.
// Oracle: Land — Island Swamp. "({T}: Add {U} or {B}.)" Untapped dual.
import { makeState, mtgCard, act, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

describe('Underground Sea — Island Swamp, untapped dual, taps for U or B', () => {
    it('has the Island and Swamp basic land subtypes (fetchable)', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('us', 'underground_sea'), counters: { tapped: false } } as MtgCardInstance], player_2: [] } });
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'us')!;
        expect(currentSubtypes(s, land).sort()).toEqual(['Island', 'Swamp']);
    });

    it('enters untapped from PLAY_LAND and taps for both U and B', () => {
        let s = makeState({ hand: { player_1: [mtgCard('us', 'underground_sea')], player_2: [] } });
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'us' });
        expect(played.error).toBeUndefined();
        s = played.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'us')!.counters?.tapped).toBeFalsy();
        for (const [key, color] of [['u', 'U'], ['b', 'B']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'us', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });
});
