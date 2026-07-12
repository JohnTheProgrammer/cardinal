import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Mana Tithe — counter target spell unless its controller pays {1}', () => {
    it('counters the spell if its controller declines/cannot pay {1}', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: 'R' },
            hand: { player_1: [mtgCard('tithe', 'mana_tithe')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tithe', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Tithe resolves, posts pay-or-counter
        expect(s.fields.pending_choices[0]?.entityId).toBe('pay_or_counter');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.counters.health.player_1).toBe(20);
    });

    it('the spell resolves if its controller pays {1}', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: 'R1' },
            hand: { player_1: [mtgCard('tithe', 'mana_tithe')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tithe', targets: ['bolt'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // bolt resolves
        expect(s.fields.stack).toHaveLength(0);
        expect(s.counters.health.player_1).toBe(17);
    });
});
