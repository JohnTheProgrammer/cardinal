// Per-card oracle test for Flash — "You may put a creature card from your hand
// onto the battlefield. If you do, sacrifice it unless you pay its mana cost
// reduced by {2}." Two chained choices: the sneak (which creature / decline)
// and the keep (pay the reduced cost, or sacrifice).
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

// Cast Flash and let it resolve (both pass priority) → the sneak choice posts.
const castAndResolve = (s: MState) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fl' });
    expect(cast.error).toBeUndefined();
    let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    return t;
};
const bf = (s: MState, pid: string) => s.fields.battlefield[pid] || [];

describe('Flash', () => {
    it('puts a creature onto the battlefield and KEEPS it by paying its cost minus {2}', () => {
        // Eternal Witness (1GG). Reduced by {2} → {G}{G}. Flash costs {1}{U}.
        let s = makeState({
            floating: { player_1: '1UGG', player_2: '' },
            hand: { player_1: [mtgCard('fl', 'flash'), mtgCard('ew', 'eternal_witness')], player_2: [] },
        });
        s = castAndResolve(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('flash_sneak');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'ew' } }).state;
        // Witness is now on the battlefield; the keep choice is pending.
        expect(bf(s, 'player_1').some(c => c.id === 'ew')).toBe(true);
        expect(s.fields.pending_choices[0]!.entityId).toBe('flash_keep');
        const pay = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: true } });
        expect(pay.error).toBeUndefined();
        s = pay.state;
        expect(bf(s, 'player_1').some(c => c.id === 'ew')).toBe(true); // survives
        expect(s.counters.floating_mana.player_1).toBe('');            // GG spent on the reduced cost
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fl')).toBe(true); // Flash to gy
    });

    it('SACRIFICE arm: declining to pay sends the creature to the graveyard', () => {
        // Only {1}{U} floating — enough for Flash, nothing left for the {G}{G}.
        let s = makeState({
            floating: { player_1: '1U', player_2: '' },
            hand: { player_1: [mtgCard('fl', 'flash'), mtgCard('ew', 'eternal_witness')], player_2: [] },
        });
        s = castAndResolve(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'ew' } }).state;
        expect(bf(s, 'player_1').some(c => c.id === 'ew')).toBe(true); // entered first
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: false } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(bf(s, 'player_1').some(c => c.id === 'ew')).toBe(false);           // sacrificed
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ew')).toBe(true); // to the graveyard
    });

    it('the pay arm is REJECTED when the reduced cost is unaffordable', () => {
        let s = makeState({
            floating: { player_1: '1U', player_2: '' }, // nothing left for {G}{G}
            hand: { player_1: [mtgCard('fl', 'flash'), mtgCard('ew', 'eternal_witness')], player_2: [] },
        });
        s = castAndResolve(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'ew' } }).state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: true } }).error).toMatch(/cannot pay/i);
    });

    it('DECLINE arm ("may"): { card: null } puts no creature in play; Flash still fizzles to the graveyard', () => {
        let s = makeState({
            floating: { player_1: '1U', player_2: '' },
            hand: { player_1: [mtgCard('fl', 'flash'), mtgCard('ew', 'eternal_witness')], player_2: [] },
        });
        s = castAndResolve(s);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(bf(s, 'player_1')).toHaveLength(0);                    // nothing entered
        expect(s.fields.hand.player_1!.some(c => c.id === 'ew')).toBe(true); // Witness still in hand
        expect(s.fields.pending_choices).toHaveLength(0);             // no keep choice
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fl')).toBe(true);
    });

    it('EMPTY UNIVERSE (totality): with no creature in hand, resolving posts NO choice', () => {
        let s = makeState({
            floating: { player_1: '1U', player_2: '' },
            hand: { player_1: [mtgCard('fl', 'flash'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
        });
        s = castAndResolve(s);
        expect(s.fields.pending_choices).toHaveLength(0); // no creatures → nothing to sneak in
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fl')).toBe(true);
    });

    it('the sneak choice rejects a non-creature card in hand', () => {
        let s = makeState({
            floating: { player_1: '1U', player_2: '' },
            hand: { player_1: [mtgCard('fl', 'flash'), mtgCard('ew', 'eternal_witness'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
        });
        s = castAndResolve(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).error).toBeTruthy();
    });
});
