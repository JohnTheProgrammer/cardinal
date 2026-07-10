import { MState, mtgCard, makeState, act, handIds } from '../../tests/harness.js';

describe('Gush', () => {
    it('hard cast for {4}{U} draws two cards', () => {
        let s = makeState({
            floating: { player_1: 'CCCCU' },
            hand: { player_1: [mtgCard('gu', 'gush')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gu' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2']);
    });

    it('pitch: return two Islands to hand instead of paying mana, still draws two', () => {
        let s = makeState({
            floating: { player_1: '' },
            hand: { player_1: [mtgCard('gu', 'gush')], player_2: [] },
            battlefield: { player_1: [
                { ...mtgCard('i1', 'island'), counters: { tapped: false } },
                { ...mtgCard('i2', 'island'), counters: { tapped: false } },
            ], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gu', method: 'pitch', payment: { returnToHand: ['i1', 'i2'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'i1' || c.id === 'i2')).toBe(false);
        expect(handIds(s, 'player_1')).toEqual(expect.arrayContaining(['i1', 'i2']));
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(handIds(s, 'player_1')).toEqual(expect.arrayContaining(['i1', 'i2', 'd1', 'd2']));
    });

    it('pitch requires TWO Islands — one is not enough', () => {
        const s = makeState({
            floating: { player_1: '' },
            hand: { player_1: [mtgCard('gu', 'gush')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('i1', 'island'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gu', method: 'pitch', payment: { returnToHand: ['i1'] } }).error).toBeDefined();
    });
});
