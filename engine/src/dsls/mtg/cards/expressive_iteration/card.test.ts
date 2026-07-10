// Per-card oracle test for Expressive Iteration.
// Oracle: "Look at the top three cards of your library. Put one of them into
// your hand, put one of them on the bottom of your library, and exile one of
// them. You may play the exiled card this turn."
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

const resolveTopSpell = (s: MState): MState => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    return s;
};

describe('Expressive Iteration — top three: one to hand, one to bottom, one exiled to play', () => {
    const setup = () => makeState({
        floating: { player_1: 'UR', player_2: '' },
        // top three: t1, t2, t3 (t4 below stays put — used to detect bottoming).
        deck: { player_1: [mtgCard('t1', 'lightning_bolt'), mtgCard('t2', 'island'), mtgCard('t3', 'mountain'), mtgCard('t4', 'forest')], player_2: [] },
        hand: { player_1: [mtgCard('ei', 'expressive_iteration')], player_2: [] },
    });

    it('distributes the top three across hand / bottom / exile and marks the exiled card impulse-playable', () => {
        let s = resolveTopSpell(act(setup(), 'CAST_SPELL', 'player_1', { cardId: 'ei' }).state);
        const sort = s.fields.pending_choices.find(c => c.entityId === 'expressive_iteration_sort');
        expect(sort).toBeDefined();
        expect(sort!.counters!.n).toBe(3);
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: 't1', bottom: 't2', exile: 't3' } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('t1');
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('t3');
        // t2 went to the bottom: deck is now [t4, t2] (t1/t3 removed, t2 bottomed).
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['t4', 't2']);
        // Exiled card carries the impulse stamp: playable by controller this turn.
        const exiled = s.fields.exile.player_1!.find(c => c.id === 't3')!;
        expect(exiled.counters!.impulsePlayableBy).toBe('player_1');
        expect(exiled.counters!.impulseTurn).toBe(s.turnState.turnNumber);
    });

    it('the exiled card can then be played this turn (impulse)', () => {
        let s = resolveTopSpell(act(setup(), 'CAST_SPELL', 'player_1', { cardId: 'ei' }).state);
        // Exile the bolt so we can play it; keep a land, bottom the third.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: 't2', bottom: 't3', exile: 't1' } }).state;
        // Play the exiled Lightning Bolt from exile (impulse), still needs its mana — float R.
        s = { ...s, counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'R' } } };
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 't1', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.stack.some(c => c.id === 't1')).toBe(true);
    });

    it('validates the assignment: each of the top three goes to a distinct bin', () => {
        let s = resolveTopSpell(act(setup(), 'CAST_SPELL', 'player_1', { cardId: 'ei' }).state);
        // Same card assigned to two bins → rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: 't1', bottom: 't1', exile: 't3' } }).error).toBeDefined();
        // A card not among the top three → rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: 't1', bottom: 't2', exile: 't4' } }).error).toBeDefined();
        // Fewer than n assignments → rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: 't1', bottom: 't2' } }).error).toBeDefined();
    });

    it('small-library: with only two cards, distributes both (n = min(3, library))', () => {
        let s = makeState({
            floating: { player_1: 'UR', player_2: '' },
            deck: { player_1: [mtgCard('t1', 'island'), mtgCard('t2', 'mountain')], player_2: [] },
            hand: { player_1: [mtgCard('ei', 'expressive_iteration')], player_2: [] },
        });
        s = resolveTopSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ei' }).state);
        const sort = s.fields.pending_choices.find(c => c.entityId === 'expressive_iteration_sort');
        expect(sort!.counters!.n).toBe(2);
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: 't1', exile: 't2' } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('t1');
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('t2');
    });

    it('empty library: n = 0, nothing to sort — resolves with no choice (totality)', () => {
        let s = makeState({
            floating: { player_1: 'UR', player_2: '' },
            deck: { player_1: [], player_2: [] },
            hand: { player_1: [mtgCard('ei', 'expressive_iteration')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ei' });
        expect(cast.error).toBeUndefined();
        s = resolveTopSpell(cast.state);
        expect(s.fields.pending_choices.find(c => c.entityId === 'expressive_iteration_sort')).toBeUndefined();
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('ei'); // fully resolved to graveyard
    });

    it('BATCHED: two sequential casts in one turn mint distinct sort choices and independent impulse stamps', () => {
        let s = makeState({
            floating: { player_1: 'URUR', player_2: '' },
            deck: { player_1: [mtgCard('a1', 'lightning_bolt'), mtgCard('a2', 'island'), mtgCard('a3', 'mountain'),
                               mtgCard('b1', 'shock'), mtgCard('b2', 'forest'), mtgCard('b3', 'swamp')], player_2: [] },
            hand: { player_1: [mtgCard('ei1', 'expressive_iteration'), mtgCard('ei2', 'expressive_iteration')], player_2: [] },
        });
        s = resolveTopSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ei1' }).state);
        const firstSort = s.fields.pending_choices.find(c => c.entityId === 'expressive_iteration_sort')!;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: 'a2', bottom: 'a3', exile: 'a1' } }).state;
        s = resolveTopSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ei2' }).state);
        const secondSort = s.fields.pending_choices.find(c => c.entityId === 'expressive_iteration_sort')!;
        expect(secondSort.id).not.toBe(firstSort.id); // distinct choice ids across firings
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { hand: 'b2', bottom: 'b3', exile: 'b1' } }).state;
        // Both exiled cards carry independent impulse stamps for this turn.
        expect(s.fields.exile.player_1!.find(c => c.id === 'a1')!.counters!.impulsePlayableBy).toBe('player_1');
        expect(s.fields.exile.player_1!.find(c => c.id === 'b1')!.counters!.impulsePlayableBy).toBe('player_1');
    });
});
