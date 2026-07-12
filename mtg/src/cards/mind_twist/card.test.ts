// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Mind Twist', () => {
    const resolve = (s: MState) => {
        let t = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        return act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    };

    it('X less than hand size: discards exactly X random cards, the rest survive', () => {
        let s: MState = makeState({
            floating: { player_1: '111B', player_2: '' }, // XB with X=3
            hand: {
                player_1: [mtgCard('mt', 'mind_twist')],
                player_2: [mtgCard('h1', 'island'), mtgCard('h2', 'mountain'), mtgCard('h3', 'forest'),
                           mtgCard('h4', 'plains'), mtgCard('h5', 'swamp')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mt', x: 3, targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.hand.player_2).toHaveLength(2);
        expect(s.fields.graveyard.player_2).toHaveLength(3);
        // Discarded cards are exactly the ones missing from the surviving hand.
        const remaining = new Set(s.fields.hand.player_2!.map(c => c.id));
        const discarded = s.fields.graveyard.player_2!.map(c => c.id);
        for (const id of discarded) expect(remaining.has(id)).toBe(false);
    });

    it('X exceeds hand size: clamps to exactly the whole hand, no error, no overflow', () => {
        let s: MState = makeState({
            floating: { player_1: '1111111111B', player_2: '' }, // X=10
            hand: {
                player_1: [mtgCard('mt', 'mind_twist')],
                player_2: [mtgCard('h1', 'island'), mtgCard('h2', 'mountain')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mt', x: 10, targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.hand.player_2).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['h1', 'h2']);
    });

    it('X=0: no cards are discarded', () => {
        let s: MState = makeState({
            floating: { player_1: 'B', player_2: '' }, // X=0
            hand: {
                player_1: [mtgCard('mt', 'mind_twist')],
                player_2: [mtgCard('h1', 'island'), mtgCard('h2', 'mountain')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mt', x: 0, targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.hand.player_2).toHaveLength(2);
        expect(s.fields.graveyard.player_2).toHaveLength(0);
    });
});
