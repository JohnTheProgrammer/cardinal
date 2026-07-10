import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Survival of the Fittest', () => {
    it('discards a creature card to tutor a creature into hand', () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('sotf', 'survival_of_the_fittest'), counters: {} }], player_2: [] },
            hand: { player_1: [mtgCard('fodder', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('other', 'island'), mtgCard('quarry', 'keen_eyed_curator')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sotf', abilityKey: 'evolve', payment: { discard: ['fodder'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        // The activated ability goes on the stack — resolve it to post the search choice.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const choice = s.fields.pending_choices[0]!;
        expect(choice.entityId).toContain('survival_of_the_fittest');
        const answer = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'quarry' } });
        expect(answer.error).toBeUndefined();
        s = answer.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'quarry')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fodder')).toBe(true); // the discarded cost
        // Only a CREATURE could be searched for — a noncreature deck card was left behind.
        expect(s.fields.deck.player_1!.some(c => c.id === 'other')).toBe(true);
    });

    it('cannot activate without a creature card in hand to discard', () => {
        const s = makeState({
            floating: { player_1: 'G', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('sotf', 'survival_of_the_fittest'), counters: {} }], player_2: [] },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [] }, // no creature card available
            deck: { player_1: [mtgCard('quarry', 'keen_eyed_curator')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sotf', abilityKey: 'evolve', payment: { discard: ['sh'] } });
        expect(res.error).toBeDefined();
    });

    it('can be activated a second time in the same turn if the mana and discard fodder allow it', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('sotf', 'survival_of_the_fittest'), counters: {} }], player_2: [] },
            hand: { player_1: [mtgCard('f1', 'grizzly_bears'), mtgCard('f2', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('q1', 'keen_eyed_curator'), mtgCard('q2', 'emeritus_of_abundance')], player_2: [] },
        });
        const first = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sotf', abilityKey: 'evolve', payment: { discard: ['f1'] } });
        expect(first.error).toBeUndefined();
        s = first.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'q1' } }).state;
        const second = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sotf', abilityKey: 'evolve', payment: { discard: ['f2'] } });
        expect(second.error).toBeUndefined();
        s = second.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'q2' } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['q1', 'q2']);
    });
});
