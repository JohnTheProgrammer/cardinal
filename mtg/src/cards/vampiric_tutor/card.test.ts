// Per-card oracle test, co-located with the card def.
// Oracle: {B} Instant — "Search your library for a card, then shuffle and
// put that card on top of it. You lose 2 life."
import { mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Vampiric Tutor', () => {
    it('puts any chosen card (unrestricted) on top of the library and loses 2 life', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('vt', 'vampiric_tutor')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'elvish_mystic')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vt' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'vampiric_tutor_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'd3' } }).state : null);
        expect(s.fields.deck.player_1![0]!.id).toBe('d3'); // on top
        expect(s.counters.health.player_1).toBe(18); // lost 2 life
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'vt')).toBe(true);
    });

    it('the search is UNRESTRICTED but MANDATORY — declining while the library has cards is illegal', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('vt', 'vampiric_tutor')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vt' });
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'vampiric_tutor_search' ? st : null); // stop, leave pending
        const pc = s.fields.pending_choices[0]!;
        expect(pc.entityId).toBe('vampiric_tutor_search');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).error).toBeDefined();
    });

    it('still loses 2 life even when the library is empty and the search fails to find anything', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('vt', 'vampiric_tutor')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vt' });
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'vampiric_tutor_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).state : null);
        expect(s.counters.health.player_1).toBe(18);
    });
});
