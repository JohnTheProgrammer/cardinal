// Per-card oracle test for Thoughtseize: "Target player reveals their hand.
// You choose a nonland card from it. That player discards that card. You
// lose 2 life." Reuses Duress's 'pick' choice template (choiceTemplateId
// ('duress','pick')) with filter 'nonland' — a broader filter than Duress's
// own 'noncreature_nonland'. See duress/card.test.ts for the sibling
// pattern this mirrors.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

const castResolve = (s: MState, targets: string[]) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'th', targets });
    expect(cast.error).toBeUndefined();
    return drainStack(cast.state);
};

describe('Thoughtseize — reveal hand, discard a chosen nonland card, lose 2 life', () => {
    it('forces the targeted player to discard a chosen nonland card, and the caster loses 2 life', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: {
                player_1: [mtgCard('th', 'thoughtseize')],
                player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('land', 'island')],
            },
        });
        s = castResolve(s, ['player_2']);
        const pick = s.fields.pending_choices[0]!;
        expect(pick.entityId).toBe('duress_pick');
        expect(pick.counters!.chooser).toBe('player_1');
        expect(s.counters.health.player_1).toBe(18); // life loss lands at resolution, before the pick is answered

        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(false);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bolt');
    });

    it('a creature qualifies (unlike Duress) — only lands are excluded', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: {
                player_1: [mtgCard('th', 'thoughtseize')],
                player_2: [mtgCard('cre', 'sheoldred'), mtgCard('land', 'island')],
            },
        });
        s = castResolve(s, ['player_2']);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'land' } }).error).toMatch(/qualify/i);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'cre' } });
        expect(done.error).toBeUndefined();
        expect(done.state.fields.graveyard.player_2!.map(c => c.id)).toContain('cre');
    });

    it('can target yourself (the oracle says "target player", not "target opponent")', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('th', 'thoughtseize'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
        });
        s = castResolve(s, ['player_1']);
        expect(s.fields.pending_choices[0]!.entityId).toBe('duress_pick');
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } });
        expect(done.error).toBeUndefined();
        expect(done.state.fields.graveyard.player_1!.map(c => c.id)).toContain('bolt');
    });

    it('TOTALITY: an all-land hand yields fail-to-find (decline is the only legal answer)', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('th', 'thoughtseize')], player_2: [mtgCard('land', 'island')] },
        });
        s = castResolve(s, ['player_2']);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'land' } }).error).toBeTruthy();
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        expect(done.state.fields.hand.player_2).toHaveLength(1);
    });
});
