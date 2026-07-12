// Per-card oracle test, co-located with the card def.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

describe('Exhume — each player puts a creature card from their graveyard onto the battlefield', () => {
    it('both players raise a creature from their own graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('ex', 'exhume')], player_2: [] },
            graveyard: { player_1: [mtgCard('mine', 'hired_claw')], player_2: [mtgCard('theirs', 'elvish_mystic')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ex' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → posts a choice per player with a creature
        // Both choices are posted (order irrelevant to the assertion below).
        for (const pc of [...s.fields.pending_choices]) {
            const chooser = pc.counters!.chooser as string;
            const card = chooser === 'player_1' ? 'mine' : 'theirs';
            s = act(s, 'SUBMIT_CHOICE', chooser, { answer: { card } }).state;
        }
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mine')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'theirs')).toBe(true);
    });

    it('a player with NO creature card in their graveyard gets no choice at all', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('ex', 'exhume')], player_2: [] },
            graveyard: { player_1: [mtgCard('mine', 'hired_claw')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ex' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices).toHaveLength(1);
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_1');
    });

    it('the choice is mandatory (given a creature) — a non-creature answer is rejected', () => {
        let s: MState = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('ex', 'exhume')], player_2: [] },
            graveyard: { player_1: [mtgCard('mine', 'hired_claw'), mtgCard('land', 'forest')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ex' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'land' } }).error).toBeTruthy();
    });
});
