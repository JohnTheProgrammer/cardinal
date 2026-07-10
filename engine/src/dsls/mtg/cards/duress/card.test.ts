// Per-card oracle test for Duress: "Target opponent reveals their hand. You
// choose a noncreature, nonland card from it. That player discards that card."
// Casting resolves into the 'pick' choice. Shared driver from the harness.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

const castResolve = (s: MState, targets: string[]) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'du', targets });
    expect(cast.error).toBeUndefined();
    return drainStack(cast.state);
};

describe('Duress', () => {
    it('forces the targeted opponent to discard a chosen noncreature, nonland card', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: {
                player_1: [mtgCard('du', 'duress')],
                player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('cre', 'sheoldred'), mtgCard('land', 'island')],
            },
        });
        s = castResolve(s, ['player_2']);
        const pick = s.fields.pending_choices[0]!;
        expect(pick.entityId).toBe('duress_pick');
        expect(pick.counters!.chooser).toBe('player_1');

        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(false);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bolt');
    });

    it('rejects picking a creature or a land (only noncreature, nonland qualifies)', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: {
                player_1: [mtgCard('du', 'duress')],
                player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('cre', 'sheoldred'), mtgCard('land', 'island')],
            },
        });
        s = castResolve(s, ['player_2']);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'cre' } }).error).toMatch(/qualify/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'land' } }).error).toMatch(/qualify/i);
    });

    it('TOTALITY: when no card qualifies (only creatures and lands), decline is the only legal answer', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: {
                player_1: [mtgCard('du', 'duress')],
                player_2: [mtgCard('cre', 'sheoldred'), mtgCard('land', 'island')],
            },
        });
        s = castResolve(s, ['player_2']);
        // A non-null pick of a nonqualifying card is rejected...
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'cre' } }).error).toBeTruthy();
        // ...and the decline resolves, discarding nothing.
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);
        expect(s.fields.hand.player_2).toHaveLength(2);
    });

    it('an empty opposing hand yields a fail-to-find (nothing to discard)', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('du', 'duress')], player_2: [] },
        });
        s = castResolve(s, ['player_2']);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        expect(done.state.fields.graveyard.player_2 ?? []).toHaveLength(0);
    });
});
