// Per-card oracle test, co-located with the card def.
// Oracle: Land — Island Mountain. "({T}: Add {U} or {R}.)"
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe('Volcanic Island — original dual land, Island Mountain, taps for U or R, no drawback', () => {
    it('is playable once per turn via PLAY_LAND and enters untapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('vi1', 'volcanic_island')], player_2: [] } });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'vi1' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vi1')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'vi1')!.counters?.tapped).toBeFalsy();
    });

    it('{T}: Add {U} or {R}', () => {
        for (const [key, color] of [['u', 'U'], ['r', 'R']] as const) {
            const land = { ...mtgCard('vi2', 'volcanic_island'), counters: { tapped: false } } as MtgCardInstance;
            let s = makeState({ battlefield: { player_1: [land], player_2: [] } });
            const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'vi2', abilityKey: key });
            expect(r.error).toBeUndefined();
            s = r.state;
            expect(s.counters.floating_mana.player_1).toBe(color);
            expect(s.fields.battlefield.player_1!.find(c => c.id === 'vi2')!.counters!.tapped).toBe(true);
        }
    });
});
