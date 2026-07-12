// Per-card oracle test for Frantic Search:
// "Draw two cards, then discard two cards. Untap up to three lands."
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';
import { choiceTemplateId } from '../../types.js';

const CHURN = choiceTemplateId('frantic_search', 'churn');

const tappedLand = (id: string, entityId = 'island') =>
    ({ ...mtgCard(id, entityId), counters: { tapped: true, summoningSickness: false, damage: 0 } });

// Resolve the instant off the stack until the churn choice posts. Bounded.
const resolveToChoice = (s: MState): MState => {
    for (let i = 0; i < 10; i++) {
        if (s.fields.pending_choices.some(c => c.entityId === CHURN)) return s;
        if (s.fields.stack.length === 0) return s;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

describe('Frantic Search — draw two, discard two, untap up to three lands', () => {
    it('draws two then discards two chosen cards, netting the two drawn cards', () => {
        let s = makeState({
            floating: { player_1: 'CCU' },
            hand: { player_1: [mtgCard('fs', 'frantic_search'), mtgCard('a', 'shock'), mtgCard('b', 'opt')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'forest')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' });
        expect(cast.error).toBeUndefined();
        s = resolveToChoice(cast.state);
        // Drew d1,d2 → hand is a,b,d1,d2 (fs left the hand on cast).
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['a', 'b', 'd1', 'd2']);
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(2);

        const churn = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'b'], untap: [] } });
        expect(churn.error).toBeUndefined();
        s = churn.state;
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']);
        // 'a' and 'b' were discarded (fs itself also lands in the graveyard on resolution).
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(['a', 'b']));
    });

    // BATCHED: one resolveChoice untaps three lands at once — three counter
    // writes computed against one snapshot, applied serially. All three flip.
    it('BATCHED: untaps up to three lands in a single resolution', () => {
        let s = makeState({
            floating: { player_1: 'CCU' },
            hand: { player_1: [mtgCard('fs', 'frantic_search'), mtgCard('a', 'shock'), mtgCard('b', 'opt')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')] },
            battlefield: { player_1: [tappedLand('l1'), tappedLand('l2', 'mountain'), tappedLand('l3', 'forest'), tappedLand('l4')] },
        });
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' }).state);
        const churn = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'b'], untap: ['l1', 'l2', 'l3'] } });
        expect(churn.error).toBeUndefined();
        s = churn.state;
        const land = (id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;
        expect(land('l1').counters!.tapped).toBe(false);
        expect(land('l2').counters!.tapped).toBe(false);
        expect(land('l3').counters!.tapped).toBe(false);
        expect(land('l4').counters!.tapped).toBe(true); // not chosen — stays tapped
    });

    it('decline arm: untap is optional (omitted) — nothing untaps', () => {
        let s = makeState({
            floating: { player_1: 'CCU' },
            hand: { player_1: [mtgCard('fs', 'frantic_search'), mtgCard('a', 'shock'), mtgCard('b', 'opt')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')] },
            battlefield: { player_1: [tappedLand('l1')] },
        });
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' }).state);
        const churn = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'b'] } }); // untap omitted
        expect(churn.error).toBeUndefined();
        s = churn.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters!.tapped).toBe(true);
    });

    it('rejects a discard that is not exactly two distinct hand cards', () => {
        let s = makeState({
            floating: { player_1: 'CCU' },
            hand: { player_1: [mtgCard('fs', 'frantic_search'), mtgCard('a', 'shock'), mtgCard('b', 'opt')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')] },
        });
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' }).state);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a'] } }).error).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'a'] } }).error).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'nope'] } }).error).toBeDefined();
        // untap may not exceed three lands
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'b'], untap: ['x', 'y', 'z', 'w'] } }).error).toBeDefined();
    });

    it('empty-hand edge: with nothing left to discard, the churn requires zero discards', () => {
        // Draw exactly two from a two-card deck; discard both back, hand empties.
        let s = makeState({
            floating: { player_1: 'CCU' },
            hand: { player_1: [mtgCard('fs', 'frantic_search')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')] },
        });
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' }).state);
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']);
        const churn = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1', 'd2'] } });
        expect(churn.error).toBeUndefined();
        expect(churn.state.fields.hand.player_1!).toHaveLength(0);
    });
});
