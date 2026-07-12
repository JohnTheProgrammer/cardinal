// Per-card oracle test for Elite Spellbinder: Flying; ETB look at a target
// opponent's hand, you MAY exile a nonland card; its owner may play it, taxed
// {2} more. Cast it (real entry) so the bind trigger registers. Harness driver.
import { MState, mtgCard, makeState, act, drainStack, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const bf = (s: MState, pid: string, id: string) => (s.fields.battlefield[pid] || []).find(c => c.id === id);
// Resolve the cast + ETB; leave the bind_pick choice pending for the caller.
const enter = (s: MState) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'esb' });
    expect(cast.error).toBeUndefined();
    return drainStack(cast.state);
};

describe('Elite Spellbinder', () => {
    it('has flying and its ETB exiles a chosen nonland, stamping the {2} tax and a standing play grant', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: {
                player_1: [mtgCard('esb', 'elite_spellbinder')],
                player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('land', 'island')],
            },
        });
        s = enter(s);
        expect(hasKeyword(s, bf(s, 'player_1', 'esb') as MtgCardInstance, 'flying')).toBe(true);
        const pick = s.fields.pending_choices[0]!;
        expect(pick.entityId).toBe('elite_spellbinder_bind_pick');

        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        const exiled = s.fields.exile.player_2!.find(c => c.id === 'bolt') as MtgCardInstance;
        expect(exiled).toBeDefined();
        expect(exiled.counters!.impulsePlayableBy).toBe('player_2'); // owner may play it
        expect(exiled.counters!.costPenalty).toBe(2);                // taxed {2} more
        expect(exiled.counters!.impulseTurn).toBe(9999);            // no turn bound
        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(false);
    });

    it('is a "may": declining exiles nothing (the opponent keeps their hand)', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('esb', 'elite_spellbinder')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = enter(s);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_2!.map(c => c.id)).toEqual(['bolt']);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
    });

    it('rejects exiling a land (only a nonland card qualifies)', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('esb', 'elite_spellbinder')], player_2: [mtgCard('land', 'island'), mtgCard('bolt', 'lightning_bolt')] },
        });
        s = enter(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'land' } }).error).toMatch(/land/i);
    });

    it('an empty opposing hand posts no bind choice at all', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('esb', 'elite_spellbinder')], player_2: [] },
        });
        s = enter(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'elite_spellbinder_bind_pick')).toBe(false);
        expect(bf(s, 'player_1', 'esb')).toBeDefined(); // it still entered
    });

    it('BATCHED-adjacent: two Spellbinders each bind independently (a firing per entry)', () => {
        // Two separate entries → two bind_pick choices, each exiling its own
        // target. (A single-settle-batch entry of two Spellbinders isn't
        // constructible in this pool — no mass-ETB effect makes two enter at once.)
        let s = makeState({
            floating: { player_1: 'WWWWWW', player_2: '' },
            hand: {
                player_1: [mtgCard('esb1', 'elite_spellbinder'), mtgCard('esb2', 'elite_spellbinder')],
                player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('shk', 'shock')],
            },
        });
        // First Spellbinder.
        let cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'esb1' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.pending_choices[0]!.entityId).toBe('elite_spellbinder_bind_pick');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).state;
        // Second Spellbinder.
        cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'esb2' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.pending_choices[0]!.entityId).toBe('elite_spellbinder_bind_pick');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'shk' } }).state;

        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['bolt', 'shk']);
    });
});
