import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Memory Lapse — counter target spell; put it on top of its library instead of the graveyard', () => {
    it('counters the spell and puts it on top of its owner\'s library (not the graveyard)', () => {
        let s = makeState({
            floating: { player_1: '1U', player_2: 'R' },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island')] },
            hand: { player_1: [mtgCard('lapse', 'memory_lapse')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lapse', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Memory Lapse resolves
        expect(s.fields.stack).toHaveLength(0);
        expect(s.counters.health.player_1).toBe(20); // bolt never resolved
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(false); // NOT the graveyard
        expect(s.fields.deck.player_2![0]!.id).toBe('bolt'); // on top of the library
    });
});
