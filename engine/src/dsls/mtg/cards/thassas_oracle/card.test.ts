// Per-card oracle test for Thassa's Oracle, co-located with card.ts.
// Oracle: "When this creature enters, look at the top X cards of your library,
// where X is your devotion to blue. Put up to one of them on top of your
// library and the rest on the bottom of your library in a random order. If X is
// greater than or equal to the number of cards in your library, you win."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe("Thassa's Oracle — enters: devotion look / win", () => {
    // Cast the Oracle and resolve it; its ETB trigger lands on the stack, so
    // return the state with the arrange choice pending (drainStack stops there).
    const enter = (s: MState, answerArrange?: (st: MState, pc: MtgCardInstance) => MState) => {
        let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'oracle' });
        expect(t.error).toBeUndefined();
        let u = t.state;
        u = act(u, 'EXCHANGE_PRIORITY', 'player_1').state;
        u = act(u, 'EXCHANGE_PRIORITY', 'player_2').state; // Oracle resolves → onto battlefield
        return drainStack(u, (st, pc) =>
            pc.entityId === 'thassas_oracle_arrange' && answerArrange ? answerArrange(st, pc) : null);
    };

    it('wins the game on entry when devotion to blue ≥ library size', () => {
        // devotion = UU (Oracle) + UUU (Tempest Djinn) = 5 ≥ library of 2 → win.
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            deck: { player_1: [mtgCard('l1', 'island'), mtgCard('l2', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('oracle', 'thassas_oracle')], player_2: [] },
            battlefield: { player_1: [readyCreature('djinn', 'tempest_djinn')], player_2: [] },
        });
        s = enter(s);
        expect(s.counters.winner).toBe('player_1');
        expect(s.counters.game_over).toBe(true);
    });

    it('wins on entry with an EMPTY library (X ≥ 0 always holds)', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            deck: { player_1: [], player_2: [] },
            hand: { player_1: [mtgCard('oracle', 'thassas_oracle')], player_2: [] },
        });
        s = enter(s);
        expect(s.counters.winner).toBe('player_1');
        expect(s.counters.game_over).toBe(true);
    });

    it('does NOT win against a fat library; keeps one on top, rest to the bottom', () => {
        // devotion = 2 (Oracle only), library of 5 → 2 < 5, so look at top 2.
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            deck: { player_1: ['d1', 'd2', 'd3', 'd4', 'd5'].map(id => mtgCard(id, 'island')), player_2: [] },
            hand: { player_1: [mtgCard('oracle', 'thassas_oracle')], player_2: [] },
        });
        s = enter(s, (st) => act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { top: 'd1' } }).state);
        expect(s.counters.game_over).toBe(false);
        const deck = s.fields.deck.player_1!;
        expect(deck).toHaveLength(5);                 // library size unchanged
        expect(deck[0]!.id).toBe('d1');               // kept on top
        expect(deck[deck.length - 1]!.id).toBe('d2'); // the other looked-at card sank to the bottom
        expect(deck[1]!.id).toBe('d3');               // untouched cards keep their order beneath the kept one
    });

    it('DECLINE arm: keep none on top → both looked-at cards go to the bottom', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            deck: { player_1: ['d1', 'd2', 'd3', 'd4', 'd5'].map(id => mtgCard(id, 'island')), player_2: [] },
            hand: { player_1: [mtgCard('oracle', 'thassas_oracle')], player_2: [] },
        });
        s = enter(s, (st) => act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { top: null } }).state);
        const deck = s.fields.deck.player_1!;
        expect(deck).toHaveLength(5);
        expect(deck[0]!.id).toBe('d3'); // the top two (d1,d2) left; d3 surfaces
        // d1 and d2 are the bottom two (random order among themselves).
        expect(deck.slice(3).map(c => c.id).sort()).toEqual(['d1', 'd2']);
    });

    it('rejects a "keep" pick that is not among the looked-at cards (validateAnswer)', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            deck: { player_1: ['d1', 'd2', 'd3', 'd4', 'd5'].map(id => mtgCard(id, 'island')), player_2: [] },
            hand: { player_1: [mtgCard('oracle', 'thassas_oracle')], player_2: [] },
        });
        // Resolve up to the pending arrange choice (enter() leaves it posted
        // because the onChoice never fires), then submit an illegal top.
        const t = enter(s); // no answerArrange → drainStack stops on the choice
        expect(t.fields.pending_choices.some(c => c.entityId === 'thassas_oracle_arrange')).toBe(true);
        const bad = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { top: 'd4' } }); // d4 is beneath the looked-at 2
        expect(bad.error).toMatch(/not among the top/i);
    });
});
