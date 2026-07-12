import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Stern Scolding', () => {
    it('counters a small creature spell (power or toughness 2 or less)', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'U', player_2: '1G' },
            hand: { player_1: [mtgCard('ss', 'stern_scolding')], player_2: [mtgCard('bear', 'grizzly_bears')] },
        });
        // p2 casts a 2/2 (power 2 <= 2) on their own turn, p1 responds with Stern Scolding.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bear' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // p2 passes with bear on the stack
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss', targets: ['bear'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Stern Scolding resolves, counters bear
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
    });

    it('cannot target a creature spell with power AND toughness both above 2', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'U', player_2: 'GG' },
            hand: { player_1: [mtgCard('ss', 'stern_scolding')], player_2: [mtgCard('big', 'keen_eyed_curator')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'big' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss', targets: ['big'] });
        expect(res.error).toBeDefined();
    });

    it('cannot target a noncreature spell', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '1' },
            hand: { player_1: [mtgCard('ss', 'stern_scolding')], player_2: [mtgCard('sh', 'shock')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss', targets: ['sh'] });
        expect(res.error).toBeDefined();
    });
});
