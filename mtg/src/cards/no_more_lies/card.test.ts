// Per-card oracle test: No More Lies — counter target spell unless its
// controller pays {3}; if countered THIS WAY, exile it instead of the
// owner's graveyard.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('No More Lies', () => {
    it("exiles the spell (not the graveyard) when its controller declines to pay {3}", () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: 'WU' },
            hand: { player_1: [mtgCard('o1', 'opt')], player_2: [mtgCard('nml', 'no_more_lies')] },
            deck: { player_1: [mtgCard('pd1', 'island')] },
        });
        // p1 casts Opt onto the stack.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'o1' }).state;
        expect(s.fields.stack.some(c => c.id === 'o1')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2

        // p2 responds with No More Lies targeting Opt.
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'nml', targets: ['o1'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const resolveNml = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // No More Lies resolves -> posts pay_or_counter to p1
        expect(resolveNml.error).toBeUndefined();
        s = resolveNml.state;

        const choice = s.fields.pending_choices[0];
        expect(choice?.entityId).toBe('pay_or_counter');
        expect(choice?.counters?.chooser).toBe('player_1'); // Opt's controller decides
        expect(choice?.counters?.amount).toBe(3);

        const decline = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: false } });
        expect(decline.error).toBeUndefined();
        s = decline.state;

        // Countered: Opt is OFF the stack, in EXILE (not the graveyard).
        expect(s.fields.stack.some(c => c.id === 'o1')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'o1')).toBe(false);
        expect(s.fields.exile.player_1!.some(c => c.id === 'o1')).toBe(true);
        // No draw happened — the countered spell never resolved.
        expect(s.fields.hand.player_1).toHaveLength(0);
    });

    it("lets the spell resolve normally when its controller pays the {3} ransom", () => {
        let s = makeState({
            floating: { player_1: 'U1111', player_2: 'WU' }, // U for Opt + 4 spare generic for the ransom (only 3 needed)
            hand: { player_1: [mtgCard('o1', 'opt')], player_2: [mtgCard('nml', 'no_more_lies')] },
            deck: { player_1: [mtgCard('pd1', 'island')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'o1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'nml', targets: ['o1'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // No More Lies resolves -> pay_or_counter posted

        const pay = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: true } });
        expect(pay.error).toBeUndefined();
        s = pay.state;
        // Opt is still on the stack, unresolved and uncountered.
        expect(s.fields.stack.some(c => c.id === 'o1')).toBe(true);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);

        s = drainStack(s, (state, pc) => pc.entityId === 'opt_scry'
            ? act(state, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state
            : null);
        // Resolved: Opt drew a card, nothing exiled or countered.
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.hand.player_1).toHaveLength(1);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
    });
});
