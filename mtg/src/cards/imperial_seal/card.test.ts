import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Imperial Seal', () => {
    it('searches for any card, puts it on top of the library, and loses 2 life', () => {
        let s = makeState({
            floating: { player_1: 'B' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('is', 'imperial_seal')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'grizzly_bears'), mtgCard('d3', 'mountain')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'is' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'imperial_seal_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'd2' } }).state : null);
        expect(s.fields.deck.player_1![0]!.id).toBe('d2'); // on top
        expect(s.fields.hand.player_1!.some(c => c.id === 'd2')).toBe(false); // NOT to hand
        expect(s.counters.health.player_1).toBe(18); // lost 2 life
    });

    it('the search is unrestricted (any card) but MANDATORY while the library has cards — decline is illegal', () => {
        let s = makeState({
            floating: { player_1: 'B' },
            hand: { player_1: [mtgCard('is', 'imperial_seal')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'is' });
        s = drainStack(cast.state);
        expect(s.fields.pending_choices[0]!.entityId).toBe('imperial_seal_search');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).error).toBeDefined();
    });

    it('with an empty library, the search may resolve as a no-op (still loses 2 life)', () => {
        let s = makeState({
            floating: { player_1: 'B' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('is', 'imperial_seal')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'is' });
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'imperial_seal_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).state : null);
        expect(s.counters.health.player_1).toBe(18);
    });
});
