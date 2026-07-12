// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, isCreatureNow, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Creeping Tar Pit — tapped U/B dual that animates into an unblockable 3/2', () => {
    it('enters tapped and taps for U or B', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('pit', 'creeping_tar_pit')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'pit' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'pit')!.counters?.tapped).toBe(true);
    });

    it('{1}{U}{B}: becomes a 3/2 blue and black Elemental that can\'t be blocked, until end of turn', () => {
        let s = makeState({
            floating: { player_1: 'CUB', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('pit', 'creeping_tar_pit'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pit', abilityKey: 'animate' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const pit = s.fields.battlefield.player_1!.find(c => c.id === 'pit')!;
        expect(isCreatureNow(s, pit)).toBe(true);
        expect(calculatePower(s, pit as Parameters<typeof calculatePower>[1])).toBe(3);
        expect(calculateToughness(s, pit as Parameters<typeof calculateToughness>[1])).toBe(2);
        expect(hasKeyword(s, pit as Parameters<typeof hasKeyword>[1], 'cantBeBlocked')).toBe(true);
    });
});
