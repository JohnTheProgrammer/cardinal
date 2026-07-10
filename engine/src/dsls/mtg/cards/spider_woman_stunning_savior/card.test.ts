// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, castingCost } from '../../tests/harness.js';

describe('Spider-Woman, Stunning Savior — {1}{W/U} 2/2 Flying, Venom Blast', () => {
    it('is castable with either W or U for the hybrid pip', () => {
        const s = makeState({ hand: { player_1: [mtgCard('sw', 'spider_woman_stunning_savior')], player_2: [] } });
        const sw = s.fields.hand.player_1!.find(c => c.id === 'sw')!;
        expect(castingCost(s, sw, 'player_1')).toBe('1(WU)');
        const paidW = act(makeState({ floating: { player_1: 'WW', player_2: '' }, hand: { player_1: [mtgCard('sw', 'spider_woman_stunning_savior')], player_2: [] } }), 'CAST_SPELL', 'player_1', { cardId: 'sw' });
        expect(paidW.error).toBeUndefined();
        const paidU = act(makeState({ floating: { player_1: 'UU', player_2: '' }, hand: { player_1: [mtgCard('sw', 'spider_woman_stunning_savior')], player_2: [] } }), 'CAST_SPELL', 'player_1', { cardId: 'sw' });
        expect(paidU.error).toBeUndefined();
    });

    it("Venom Blast: an opponent's artifact/creature enters tapped, but the controller's own don't", () => {
        // p2 (the opponent) casts a creature on their own turn — must enter tapped.
        let t = makeState({
            activePlayerId: 'player_2',
            battlefield: { player_1: [{ ...mtgCard('sw', 'spider_woman_stunning_savior'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
            floating: { player_1: '', player_2: 'GG' },
            hand: { player_1: [], player_2: [mtgCard('bear2', 'grizzly_bears')] },
        });
        const castT = act(t, 'CAST_SPELL', 'player_2', { cardId: 'bear2' });
        expect(castT.error).toBeUndefined();
        t = castT.state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(t.fields.battlefield.player_2!.find(c => c.id === 'bear2')!.counters?.tapped).toBe(true);

        // p1 (the controller) casts their own creature — enters untapped.
        let u = makeState({
            battlefield: { player_1: [{ ...mtgCard('sw', 'spider_woman_stunning_savior'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('bear1', 'grizzly_bears')], player_2: [] },
        });
        const castU = act(u, 'CAST_SPELL', 'player_1', { cardId: 'bear1' });
        expect(castU.error).toBeUndefined();
        u = castU.state;
        u = act(u, 'EXCHANGE_PRIORITY', 'player_1').state;
        u = act(u, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(u.fields.battlefield.player_1!.find(c => c.id === 'bear1')!.counters?.tapped).toBeFalsy();
    });
});
