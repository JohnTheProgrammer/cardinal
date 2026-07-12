// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Counterspell — Counter target spell', () => {
    it('counters a spell on the stack, sending it to its owner\'s graveyard', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UU', player_2: 'RR' },
            hand: { player_1: [mtgCard('cs', 'counterspell')], player_2: [mtgCard('bolt', 'lightning_strike')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → p1's response window
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cs', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Counterspell resolves
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // bolt gone — never resolves
        expect(s.counters.health.player_1).toBe(20);
    });

    it('rejects targeting something that is not a spell on the stack', () => {
        const s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('cs', 'counterspell')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'cs', targets: ['player_2'] }).error)
            .toMatch(/not a spell on the stack/i);
    });
});
