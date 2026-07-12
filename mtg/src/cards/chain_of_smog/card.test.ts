// Per-card oracle test for Chain of Smog. Oracle:
//   "Target player discards two cards. That player may copy this spell and may
//    choose a new target for that copy."
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

const island = (id: string) => mtgCard(id, 'island');

/** Cast Chain of Smog (player_1) at `targetPlayer` and resolve it off the
 *  stack so its toss/chain choices are posted. Bounded + error-checked. */
function castChain(opts: { p1hand?: MtgCardInstance[]; p2hand: MtgCardInstance[]; target: string }): MState {
    let s = makeState({
        floating: { player_1: 'BBB', player_2: '' },
        hand: { player_1: [mtgCard('cos', 'chain_of_smog'), ...(opts.p1hand ?? [])], player_2: opts.p2hand },
    });
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cos', targets: [opts.target] });
    if (cast.error) throw new Error(cast.error);
    s = cast.state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Chain resolves → toss + chain choices
    return s;
}

describe('Chain of Smog', () => {
    it('the target player discards exactly two cards, then may decline the copy', () => {
        let s = castChain({ p2hand: [island('a'), island('b'), island('c')], target: 'player_2' });
        const toss = s.fields.pending_choices.find(c => c.entityId === 'chain_of_smog_toss');
        expect(toss).toBeDefined();
        // Must discard exactly two, from hand.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: ['a'] } }).error).toBeTruthy();
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: ['a', 'nope'] } }).error).toBeTruthy();
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: ['a', 'b'] } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_2!.map(c => c.id)).toEqual(['c']);
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['a', 'b']);
        // Now decline the copy — nothing further happens.
        const decline = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { copy: false } });
        expect(decline.error).toBeUndefined();
        s = decline.state;
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('the target may copy the spell at a new target, chaining another discard-two', () => {
        // player_2 is hit, discards two, then copies BACK at player_1.
        let s = castChain({
            p1hand: [island('x'), island('y'), island('z')],
            p2hand: [island('a'), island('b'), island('c')],
            target: 'player_2',
        });
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: ['a', 'b'] } }).state;
        const copy = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { copy: true, target: 'player_1' } });
        expect(copy.error).toBeUndefined();
        s = copy.state;
        // The copy is on the stack, controlled by player_2, aimed at player_1.
        expect(s.fields.stack.some(c => c.entityId === 'chain_of_smog')).toBe(true);
        // Resolve the copy (bounded) → player_1's toss choice posts.
        for (let i = 0; i < 8 && !s.fields.pending_choices.some(c => c.entityId === 'chain_of_smog_toss'); i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        const toss2 = s.fields.pending_choices.find(c => c.entityId === 'chain_of_smog_toss');
        expect(toss2).toBeDefined();
        expect(toss2!.counters!.chooser).toBe('player_1'); // the copy's new target discards
        const d2 = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['x', 'y'] } });
        expect(d2.error).toBeUndefined();
        s = d2.state;
        // x and y are now binned (the graveyard also holds the resolved original 'cos').
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(['x', 'y']));
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['z']);
    });

    it('a target with only one card discards just that one (min of hand size)', () => {
        let s = castChain({ p2hand: [island('only')], target: 'player_2' });
        const toss = s.fields.pending_choices.find(c => c.entityId === 'chain_of_smog_toss');
        expect(toss!.counters!.n).toBe(1);
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: ['only'] } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_2).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(['only']);
    });

    it('a target with an empty hand posts no toss choice but may still copy (totality)', () => {
        let s = castChain({ p2hand: [], target: 'player_2' });
        expect(s.fields.pending_choices.some(c => c.entityId === 'chain_of_smog_toss')).toBe(false);
        const chain = s.fields.pending_choices.find(c => c.entityId === 'chain_of_smog_chain');
        expect(chain).toBeDefined();
        // Decline — clears cleanly.
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { copy: false } });
        expect(done.error).toBeUndefined();
        expect(done.state.fields.pending_choices).toHaveLength(0);
    });

    // BATCHED (one source, two events in a batch): the single toss resolution
    // fires two DISCARD_CARD siblings against one snapshot. Both must land in the
    // graveyard — neither discard may clobber the other.
    it('BATCHED: both discards of one toss land in the graveyard', () => {
        let s = castChain({ p2hand: [island('a'), island('b'), island('c'), island('d')], target: 'player_2' });
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: ['b', 'd'] } });
        expect(done.error).toBeUndefined();
        // Exactly two discard events, both distinct cards binned.
        expect(done.delta.filter(a => a.type === 'DISCARD_CARD')).toHaveLength(2);
        s = done.state;
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['b', 'd']);
        expect(s.fields.hand.player_2!.map(c => c.id).sort()).toEqual(['a', 'c']);
    });
});
