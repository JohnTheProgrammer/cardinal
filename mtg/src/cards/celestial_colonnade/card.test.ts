// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, isCreatureNow, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Celestial Colonnade — tapped W/U dual that animates into a 4/4 flier', () => {
    it('enters tapped and taps for W or U', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('col', 'celestial_colonnade')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'col' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'col')!.counters?.tapped).toBe(true);

        let t = makeState({
            battlefield: { player_1: [{ ...mtgCard('col2', 'celestial_colonnade'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(t, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'col2', abilityKey: 'w' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('W');
    });

    it('{3}{W}{U}: becomes a 4/4 white and blue Elemental with flying and vigilance until end of turn', () => {
        let s = makeState({
            floating: { player_1: 'CCCWU', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('col', 'celestial_colonnade'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'col', abilityKey: 'animate' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const col = s.fields.battlefield.player_1!.find(c => c.id === 'col')!;
        expect(isCreatureNow(s, col)).toBe(true);
        expect(calculatePower(s, col as Parameters<typeof calculatePower>[1])).toBe(4);
        expect(calculateToughness(s, col as Parameters<typeof calculateToughness>[1])).toBe(4);
        expect(hasKeyword(s, col as Parameters<typeof hasKeyword>[1], 'flying')).toBe(true);
        expect(hasKeyword(s, col as Parameters<typeof hasKeyword>[1], 'vigilance')).toBe(true);
    });
});
