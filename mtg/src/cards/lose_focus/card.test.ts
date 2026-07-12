import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Lose Focus — Replicate {U}; counter target spell unless its controller pays {2}', () => {
    it('counters the spell if its controller declines to pay {2}', () => {
        let s = makeState({
            floating: { player_1: '1U', player_2: 'R' },
            hand: { player_1: [mtgCard('lf', 'lose_focus')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lf', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves, posts pay-or-counter
        expect(s.fields.pending_choices[0]?.entityId).toBe('pay_or_counter');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
    });

    it('replicate {U} mints a retargetable copy — two spells countered off one cast', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UUUCC', player_2: 'RR' },
            hand: { player_1: [mtgCard('lf', 'lose_focus')], player_2: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 's1', targets: ['player_1'] }).state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 's2', targets: ['player_1'] }).state; // caster retains priority
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Replicated once (x: 1): original targets s2, the copy is retargeted at s1.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lf', targets: ['s2'], x: 1 });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['s1'] } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        for (let i = 0; i < 12; i++) {
            const pending = s.fields.pending_choices[0];
            if (pending?.entityId === 'pay_or_counter') {
                const r = act(s, 'SUBMIT_CHOICE', pending.counters!.chooser as string, { answer: { pay: false } });
                expect(r.error).toBeUndefined();
                s = r.state;
                continue;
            }
            if (s.fields.stack.length === 0) break;
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['s1', 's2']); // both shocks countered
    });
});
