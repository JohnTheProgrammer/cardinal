// Per-card oracle test, co-located with the card def. Complements wave-10e
// (which only counts the tokens) with the type-collapse arithmetic, X=0 no-op,
// the draw-clamp, and a failing-by-design guard on the token's printed P/T.
//   Occult Epiphany — {X}{U} Instant. Draw X, then discard X. Create a 1/1
//   white Spirit creature token with flying for EACH card TYPE among the
//   cards discarded this way.
import { mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Occult Epiphany — draw X / discard X / a Spirit per discarded card TYPE', () => {
    it('X=2 discarding two different card types → two Spirits (and the discards are binned)', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' }, // {X=2}{U}
            hand: { player_1: [mtgCard('oe', 'occult_epiphany')], player_2: [] },
            deck: { player_1: [mtgCard('c1', 'grizzly_bears'), mtgCard('i1', 'lightning_bolt'), mtgCard('extra', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'oe', x: 2 });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'occult_epiphany_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['c1', 'i1'] } }).state : null);
        // creature + instant = two distinct types → two Spirits.
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId?.startsWith('spirit_token'))).toHaveLength(2);
        const gy = s.fields.graveyard.player_1!.map(c => c.id); // also holds the resolved Epiphany itself
        expect(gy).toContain('c1');
        expect(gy).toContain('i1');
        expect(s.fields.hand.player_1!.some(c => c.id === 'extra')).toBe(false); // was never drawn (top two only)
    });

    it('discarding two cards of the SAME type collapses to one Spirit', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            hand: { player_1: [mtgCard('oe', 'occult_epiphany')], player_2: [] },
            deck: { player_1: [mtgCard('c1', 'grizzly_bears'), mtgCard('c2', 'hullbreacher')], player_2: [] }, // both creatures
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'oe', x: 2 });
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'occult_epiphany_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['c1', 'c2'] } }).state : null);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId?.startsWith('spirit_token'))).toHaveLength(1); // one type → one Spirit
    });

    it('X=0 is a no-op: no draw, no discard choice, no Spirits', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('oe', 'occult_epiphany')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'oe', x: 0 });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(false); // nothing drawn
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
    });

    it('the discard demands EXACTLY X distinct cards actually in hand', () => {
        // X=2 with three cards in the library (drawing two is safe, no decking).
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' }, // {X=2}{U}
            hand: { player_1: [mtgCard('oe', 'occult_epiphany')], player_2: [] },
            deck: { player_1: [mtgCard('c1', 'grizzly_bears'), mtgCard('c2', 'island'), mtgCard('c3', 'forest')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'oe', x: 2 });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, (st, pc) => {
            if (pc.entityId !== 'occult_epiphany_toss') return null;
            expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['c1'] } }).error).toBeDefined();        // too few
            expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['c1', 'c1'] } }).error).toBeDefined();  // duplicate
            expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['c1', 'c3'] } }).error).toBeDefined();  // c3 still in library
            return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['c1', 'c2'] } }).state;
        });
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'c1')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'c2')).toBe(true);
        // creature + land = two types → two Spirits.
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId?.startsWith('spirit_token'))).toHaveLength(2);
    });

    // Oracle creates a 1/1 white flying Spirit. Fixed (merge pass): the card now
    // mints `spirit_token_11` (the 1/1 flyer) instead of `spirit_token` (a 2/2);
    // wave-10e's assertion was reconciled to match in the same edit.
    it('the created Spirit is a 1/1 with flying (spirit_token_11)', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' }, // {X=1}{U}
            hand: { player_1: [mtgCard('oe', 'occult_epiphany')], player_2: [] },
            deck: { player_1: [mtgCard('c1', 'grizzly_bears')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'oe', x: 1 });
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'occult_epiphany_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['c1'] } }).state : null);
        const spirit = s.fields.battlefield.player_1!.find(c => c.entityId?.startsWith('spirit_token'))!;
        expect(spirit).toBeDefined();
        expect(spirit.entityId).toBe('spirit_token_11'); // oracle: 1/1 white flying Spirit
    });
});
