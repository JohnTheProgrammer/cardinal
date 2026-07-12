// Per-card oracle test for Brainstorm.
// Oracle: "Draw three cards, then put two cards from your hand on top of your
//          library in any order."
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

describe('Brainstorm', () => {
    const setup = (extraDeck: MtgCardInstance[] = []) => makeState({
        floating: { player_1: 'U' },
        hand: { player_1: [mtgCard('bs', 'brainstorm')] },
        deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'swamp'),
                           mtgCard('d4', 'forest'), mtgCard('d5', 'plains'), ...extraDeck] },
    });

    const resolveToChoice = (s: MState): MState => {
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bs' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Brainstorm resolves: draw 3, post putback
        return s;
    };

    it('draws three, then puts two back on top — first listed ends topmost', () => {
        let s = resolveToChoice(setup());
        expect(s.fields.pending_choices[0]!.entityId).toBe('brainstorm_putback');
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2', 'd3']); // drew top 3

        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { back: ['d1', 'd2'] } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d3']); // net +1 card, two returned
        // d1 was listed first ⇒ ends on top; d2 just beneath it; then the untouched d4, d5.
        expect(s.fields.deck.player_1!.slice(0, 4).map(c => c.id)).toEqual(['d1', 'd2', 'd4', 'd5']);
    });

    it('putback answer must be exactly two distinct cards from your hand', () => {
        const s = resolveToChoice(setup());
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { back: ['d1'] } }).error).toMatch(/two/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { back: ['d1', 'd2', 'd3'] } }).error).toMatch(/two/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { back: ['d1', 'd1'] } }).error).toMatch(/two/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { back: ['d1', 'nope'] } }).error).toMatch(/not in your hand/i);
    });

    it('BATCHED: two Brainstorms on the stack each post a distinct putback choice keyed by their own instance id', () => {
        // Cast both at instant speed before either resolves; the choice-poster's
        // uniq is the spell instance id, so the two choices must not collide.
        let s = makeState({
            floating: { player_1: 'UU' },
            hand: { player_1: [mtgCard('bs1', 'brainstorm'), mtgCard('bs2', 'brainstorm')] },
            deck: { player_1: Array.from({ length: 8 }, (_, i) => mtgCard(`x${i}`, 'island')) },
        });
        let cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bs1' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bs2' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.stack).toHaveLength(2);

        // Resolve bs2 (top): draw 3, post its putback.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const firstChoice = s.fields.pending_choices[0]!;
        expect(firstChoice.entityId).toBe('brainstorm_putback');
        const firstId = firstChoice.id;
        let ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { back: ['x0', 'x1'] } });
        expect(ans.error).toBeUndefined();
        s = ans.state;

        // Resolve bs1: draw 3, post the SECOND putback — a different choice id.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const secondChoice = s.fields.pending_choices[0]!;
        expect(secondChoice.entityId).toBe('brainstorm_putback');
        expect(secondChoice.id).not.toBe(firstId); // no collision across the batch
        ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { back: ['x2', 'x3'] } });
        expect(ans.error).toBeUndefined();
        s = ans.state;

        // Net: drew 6, put back 4 → hand grew by 2 (both spells left the stack).
        expect(s.fields.hand.player_1!).toHaveLength(2);
        expect(s.fields.stack).toHaveLength(0);
    });
});
