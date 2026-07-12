// Per-card oracle test for Doomsday: "Search your library and graveyard for
// five cards and exile the rest. Put the chosen cards on top of your library in
// any order. You lose half your life, rounded up." Casting resolves into the
// 'pile' choice. Shared driver from the harness.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

const castResolve = (s: MState, cardId: string) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId });
    expect(cast.error).toBeUndefined();
    return drainStack(cast.state);
};

describe('Doomsday', () => {
    it('piles five (first on top), exiles the rest of library+graveyard, and loses half life rounded up', () => {
        let s = makeState({
            floating: { player_1: 'BBB', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('dd', 'doomsday')], player_2: [] },
            deck: { player_1: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'].map(id => mtgCard(id, 'island')), player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'mountain'), mtgCard('g2', 'mountain')], player_2: [] },
        });
        s = castResolve(s, 'dd');
        const pile = s.fields.pending_choices[0]!;
        expect(pile.entityId).toBe('doomsday_pile');
        expect(pile.counters!.n).toBe(5);

        const chosen = ['d1', 'g1', 'd3', 'd5', 'd7']; // first ends on top
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: chosen } });
        expect(done.error).toBeUndefined();
        s = done.state;

        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(chosen); // exact top-of-library order
        // g1 → deck, g2 → exile; only Doomsday itself is left in the graveyard.
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['dd']);
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['d2', 'd4', 'd6', 'g2']);
        expect(s.counters.health.player_1).toBe(10); // lost ceil(20/2) = 10
    });

    it('rounds the life loss UP on odd life (7 → lose 4 → 3)', () => {
        let s = makeState({
            floating: { player_1: 'BBB', player_2: '' },
            health: { player_1: 7, player_2: 20 },
            hand: { player_1: [mtgCard('dd', 'doomsday')], player_2: [] },
            deck: { player_1: ['d1', 'd2', 'd3', 'd4', 'd5'].map(id => mtgCard(id, 'island')), player_2: [] },
        });
        s = castResolve(s, 'dd');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['d1', 'd2', 'd3', 'd4', 'd5'] } }).state;
        expect(s.counters.health.player_1).toBe(3); // 7 − ceil(7/2)=4
    });

    it('validator rejects the wrong count, duplicates, and piling Doomsday itself', () => {
        let s = makeState({
            floating: { player_1: 'BBB', player_2: '' },
            hand: { player_1: [mtgCard('dd', 'doomsday')], player_2: [] },
            deck: { player_1: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map(id => mtgCard(id, 'island')), player_2: [] },
        });
        s = castResolve(s, 'dd');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['d1', 'd2', 'd3', 'd4'] } }).error).toBeTruthy(); // 4 ≠ 5
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['d1', 'd1', 'd2', 'd3', 'd4'] } }).error).toBeTruthy(); // dup
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['d1', 'd2', 'd3', 'd4', 'dd'] } }).error).toBeTruthy(); // itself
    });

    it('clamps n when library+graveyard hold fewer than five (small pool → keep all, exile none)', () => {
        let s = makeState({
            floating: { player_1: 'BBB', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('dd', 'doomsday')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'mountain')], player_2: [] },
        });
        s = castResolve(s, 'dd');
        expect(s.fields.pending_choices[0]!.counters!.n).toBe(3); // min(5, pool of 3)
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['g1', 'd2', 'd1'] } }).state;
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['g1', 'd2', 'd1']);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
        expect(s.counters.health.player_1).toBe(10);
    });
});
