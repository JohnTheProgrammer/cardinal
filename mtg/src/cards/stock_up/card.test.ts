import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Stock Up', () => {
    it('looks at the top 5, puts exactly 2 into hand, and bottoms the rest', () => {
        let s = makeState({
            floating: { player_1: '11U', player_2: '' },
            hand: { player_1: [mtgCard('su', 'stock_up')], player_2: [] },
            deck: {
                player_1: ['a', 'b', 'c', 'd', 'e', 'z'].map(x => mtgCard(x, 'island')),
                player_2: [],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'su' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Stock Up resolves, posts the dig choice
        const choice = s.fields.pending_choices[0]!;
        expect(choice.entityId).toBe('dig_hand_bottom');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: ['a', 'b'], bottom: ['c', 'd', 'e'] } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['a', 'b']);
        // Only the 5 revealed cards move; the 6th ('z') stays on top untouched.
        expect(s.fields.deck.player_1![0]!.id).toBe('z');
        expect(s.fields.deck.player_1!.slice(-3).map(c => c.id).sort()).toEqual(['c', 'd', 'e']);
        expect(s.fields.deck.player_1).toHaveLength(4); // 6 - 2 taken to hand
    });

    it('rejects an answer that takes more than 2 cards to hand', () => {
        let s = makeState({
            floating: { player_1: '11U', player_2: '' },
            hand: { player_1: [mtgCard('su', 'stock_up')], player_2: [] },
            deck: {
                player_1: ['a', 'b', 'c', 'd', 'e'].map(x => mtgCard(x, 'island')),
                player_2: [],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'su' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: ['a', 'b', 'c'], bottom: ['d', 'e'] } });
        expect(res.error).toBeDefined();
    });
});
