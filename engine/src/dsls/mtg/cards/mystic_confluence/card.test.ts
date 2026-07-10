// Per-card oracle test for Mystic Confluence. Oracle:
//   "Choose three. You may choose the same mode more than once.
//    • Counter target spell unless its controller pays {3}.
//    • Return target creature to its owner's hand.
//    • Draw a card."
// The three picks ride index-parallel modes/modeTargets. Sibling draws would
// collide on the library top, so draw picks aggregate into ONE counted
// DRAW_CARD; counters/bounces run per selection (distinct targets).
import { MState, mtgCard, makeState, readyCreature, act, handIds, MtgCardInstance } from '../../tests/harness.js';

/** Pass priority both ways to resolve the top of stack; stops at any pending
 *  choice (e.g. the pay-or-counter the counter mode posts). Bounded. */
function resolve(s: MState): MState {
    for (let i = 0; i < 8 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe('Mystic Confluence — choose three (repeatable) modal instant', () => {
    it('BATCHED: Draw chosen three times draws three DISTINCT cards (aggregated, not one card thrice)', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mystic_confluence')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', modes: ['draw', 'draw', 'draw'], modeTargets: [null, null, null], targets: [] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2', 'd3']); // three real cards, no collision
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(3);
    });

    it('BATCHED: Return chosen twice bounces two DIFFERENT creatures to their OWNER\'s hand', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mystic_confluence')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears'), readyCreature('wurm', 'worldspine_wurm')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'mc', modes: ['bounce', 'bounce', 'draw'], modeTargets: ['bear', 'wurm', null], targets: ['bear', 'wurm'],
        });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(handIds(s, 'player_2').sort()).toEqual(['bear', 'wurm']); // both to their OWNER (p2), no collision
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear' || c.id === 'wurm')).toBe(false);
        expect(handIds(s, 'player_1')).toContain('d1'); // the third mode drew
    });

    it('counter + bounce + draw in one cast: pay-or-counter posts, creature bounces, controller draws', () => {
        const shock = { ...mtgCard('shk', 'shock'), counters: { controller: 'player_2', targets: 'player_1' } } as MtgCardInstance;
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mystic_confluence')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
            stack: [shock],
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', modes: ['counter', 'bounce', 'draw'], modeTargets: ['shk', 'bear', null], targets: ['shk', 'bear'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'pay_or_counter')).toBe(true);
        expect(handIds(s, 'player_2')).toContain('bear'); // bounced to owner
        expect(handIds(s, 'player_1')).toContain('d1');   // drew
    });

    it('must choose exactly three modes, but the same MODE repeated is legal (same TARGET twice is not)', () => {
        const s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mystic_confluence')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', modes: ['draw', 'draw'], modeTargets: [null, null], targets: [] }).error).toBeTruthy();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', modes: ['bounce', 'bounce', 'draw'], modeTargets: ['bear', 'bear', null], targets: ['bear'] }).error).toBeTruthy();
        // Same MODE thrice is fine (repeatable modal).
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', modes: ['draw', 'draw', 'draw'], modeTargets: [null, null, null], targets: [] }).error).toBeUndefined();
    });

    it('totality: Draw thrice into a two-card library draws two, then decks — no crash', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mystic_confluence')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', modes: ['draw', 'draw', 'draw'], modeTargets: [null, null, null], targets: [] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2']);
        expect(s.counters.decked.player_1).toBe(true); // ran the library dry drawing the third
    });
});
