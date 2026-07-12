// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Miscalculation', () => {
    it("counters target spell if its controller declines or can't pay {2}", () => {
        let s: MState = makeState({
            priority: 'player_2', // p2 holds priority to cast Bolt at instant speed
            floating: { player_1: 'U1', player_2: 'R' }, // p1 casts Miscalculation, p2 has only R (can't pay {2})
            hand: { player_1: [mtgCard('mc', 'miscalculation')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        const boltCast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] });
        expect(boltCast.error).toBeUndefined();
        s = boltCast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pass to p1
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Miscalculation resolves → posts pay-or-counter
        // p2 declines/can't pay {2} — the shared pay_or_counter choice offers a decline arm.
        const pc = s.fields.pending_choices.find(c => c.entityId === 'pay_or_counter');
        expect(pc).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        s = drainStack(s);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.fields.stack.some(c => c.id === 'bolt')).toBe(false);
    });

    it('spell resolves normally if its controller pays the {2}', () => {
        let s: MState = makeState({
            priority: 'player_2',
            floating: { player_1: 'U1', player_2: 'RR11' }, // p2 has {2} spare after casting Bolt
            hand: { player_1: [mtgCard('mc', 'miscalculation')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        const boltCast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] });
        expect(boltCast.error).toBeUndefined();
        s = boltCast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Miscalculation resolves → posts pay-or-counter
        const life0 = s.counters.health.player_1!;
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } }).state;
        expect(s.counters.floating_mana.player_2).toHaveLength(1); // R11 minus the {2} generic payment
        s = drainStack(s);
        expect(s.fields.stack.some(c => c.id === 'bolt')).toBe(false);
        expect(s.counters.health.player_1).toBe(life0 - 3); // Bolt resolved, dealing 3
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true); // Bolt is owned by p2
    });

    it('cycling {2}: discards Miscalculation from hand and draws a card', () => {
        let s: MState = makeState({
            floating: { player_1: '11', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'miscalculation')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const res = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'mc' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mc')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'mc')).toBe(false);
        expect(s.counters.floating_mana.player_1).toBe('');
        // Cycling's draw goes through the same stack path other cycling cards use.
        s = drainStack(s);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });
});
