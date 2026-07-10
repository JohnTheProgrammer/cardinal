// Per-card oracle test, co-located with the card def.
// Oracle: Basic Land — Mountain. "({T}: Add {R}.)"
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe('Mountain — basic land, taps for red', () => {
    it('{T}: Add {R}', () => {
        const land = { ...mtgCard('m1', 'mountain'), counters: { tapped: false } } as MtgCardInstance;
        let s = makeState({ battlefield: { player_1: [land], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'm1' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('R');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'm1')!.counters!.tapped).toBe(true);
    });

    it('is a basic land, playable once per turn via PLAY_LAND', () => {
        let s = makeState({ hand: { player_1: [mtgCard('m2', 'mountain')], player_2: [] } });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'm2' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'm2')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'm2')!.counters?.tapped).toBeFalsy(); // enters untapped
    });
});
