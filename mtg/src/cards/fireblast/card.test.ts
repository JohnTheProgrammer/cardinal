import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Fireblast', () => {
    it('hard cast for {4}{R}{R} deals 4 damage to any target', () => {
        let s = makeState({
            floating: { player_1: 'CCCCRR' },
            hand: { player_1: [mtgCard('fb', 'fireblast')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fb', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.counters.health.player_2).toBe(16);
    });

    it('pitch: sacrifice two Mountains instead of paying mana, still deals 4', () => {
        let s = makeState({
            floating: { player_1: '' },
            hand: { player_1: [mtgCard('fb', 'fireblast')], player_2: [] },
            battlefield: { player_1: [
                { ...mtgCard('m1', 'mountain'), counters: { tapped: false } },
                { ...mtgCard('m2', 'mountain'), counters: { tapped: false } },
            ], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fb', targets: ['player_2'], method: 'pitch', payment: { sacrifice: ['m1', 'm2'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'm1' || c.id === 'm2')).toBe(false);
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(16);
    });

    it('pitch cost requires exactly two Mountains — one Mountain is not enough', () => {
        const s = makeState({
            floating: { player_1: '' },
            hand: { player_1: [mtgCard('fb', 'fireblast')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('m1', 'mountain'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fb', targets: ['player_2'], method: 'pitch', payment: { sacrifice: ['m1'] } }).error)
            .toBeDefined();
    });
});
