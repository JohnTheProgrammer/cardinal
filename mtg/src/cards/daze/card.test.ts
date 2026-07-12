// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe("Daze — pitch (return an Island) or {1}{U}; counter unless controller pays {1}", () => {
    it('countered unless {1} is paid: declining counters the spell', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UU', player_2: 'R' },
            hand: { player_1: [mtgCard('dz', 'daze')], player_2: [mtgCard('bolt', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → p1's window
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dz', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Daze resolves → pay-or-counter choice
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.fields.stack).toHaveLength(0);
    });

    it('can be cast for free by returning an Island instead of paying {1}{U}', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [mtgCard('dz', 'daze')], player_2: [mtgCard('bolt', 'shock')] },
            battlefield: { player_1: [readyCreature('isl', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dz', targets: ['bolt'], method: 'pitch', payment: { returnToHand: ['isl'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'isl')).toBe(true); // Island returned to hand
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
    });
});
