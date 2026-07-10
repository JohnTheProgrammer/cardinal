import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Abandoned Air Temple — conditional tapped entry, {T}: Add {W}, and the counter sweep', () => {
    it('enters tapped with no basic land, untapped once you control one', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('temple', 'abandoned_air_temple')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'temple' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'temple')!.counters?.tapped).toBe(true);

        let t = makeState({
            hand: { player_1: [mtgCard('temple2', 'abandoned_air_temple')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('isl', 'island'), counters: { tapped: false } }], player_2: [] },
        });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'temple2' }).state;
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'temple2')!.counters?.tapped).toBe(false);
    });

    it('taps for {W}', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('temple', 'abandoned_air_temple'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'temple' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('W');
    });

    it('{3}{W}, {T}: puts a +1/+1 counter on each creature you control (not the opponent\'s)', () => {
        let s = makeState({
            floating: { player_1: 'CCCW', player_2: '' },
            battlefield: {
                player_1: [{ ...mtgCard('temple', 'abandoned_air_temple'), counters: { tapped: false } }, readyCreature('c1', 'hired_claw'), readyCreature('c2', 'hired_claw')],
                player_2: [readyCreature('opp', 'hired_claw')],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'temple', abilityKey: 'inspire' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'c1')!.counters?.plus1).toBe(1);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'c2')!.counters?.plus1).toBe(1);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'opp')!.counters?.plus1).toBeUndefined();
    });
});
