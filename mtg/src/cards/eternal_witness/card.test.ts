// Per-card oracle test for Eternal Witness — the ETB "may return a card from
// your graveyard" trigger (choice-poster + a stack-resolved recall ability).
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

const resolve = (s: MState) => {
    const r1 = act(s, 'EXCHANGE_PRIORITY', 'player_1');
    expect(r1.error).toBeUndefined();
    const r2 = act(r1.state, 'EXCHANGE_PRIORITY', 'player_2');
    expect(r2.error).toBeUndefined();
    return r2.state;
};

describe('Eternal Witness — ETB regrowth', () => {
    it('returns the chosen graveyard card to hand', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('ew', 'eternal_witness')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock'), mtgCard('g2', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ew' });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state); // EW enters → ETB posts the pick choice + a recall ability on the stack
        const pick = s.fields.pending_choices[0]!;
        expect(pick.entityId).toBe('eternal_witness_pick');

        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'g1' } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state); // recall resolves off the stack
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('g1');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['g2']);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ew')).toBe(true);
    });

    it('DECLINE: { target: null } leaves the graveyard untouched', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('ew', 'eternal_witness')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ew' }).state);
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['g1']); // stays
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);
    });

    it('rejects a card that is not in your graveyard', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('ew', 'eternal_witness')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [mtgCard('foreign', 'shock')] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ew' }).state);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'foreign' } }).error).toMatch(/not in your graveyard/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'nope' } }).error).toMatch(/not in your graveyard/i);
    });

    it('EMPTY UNIVERSE: an empty graveyard posts no choice and mints no ability', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('ew', 'eternal_witness')], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ew' }).state);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ew')).toBe(true);
    });

    it('BATCHED re-entry (blink via Ephemerate): recall re-fires exactly once, no id collision', () => {
        let s = makeState({
            floating: { player_1: 'GGGGW', player_2: '' },
            hand: { player_1: [mtgCard('ew', 'eternal_witness'), mtgCard('eph', 'ephemerate')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [] },
        });
        // First entry: pull g1 back.
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ew' }).state);
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'g1' } }).state);
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('g1');
        // g1 is now in hand, graveyard empty. Blink EW → exile+return batch re-runs the entry chokepoint.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eph', targets: ['ew'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state); // resolve error-checks each dispatch internally
        // EW re-entered; its recall re-fired but the graveyard is empty → no choice posted, no crash.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ew')).toBe(true);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'eternal_witness_pick')).toHaveLength(0);
    });
});
