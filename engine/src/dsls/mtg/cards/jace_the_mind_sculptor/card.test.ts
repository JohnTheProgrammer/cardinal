// Per-card oracle test for Jace, the Mind Sculptor.
//   +2  fateseal — look at target player's top card, may bottom it.
//    0  brainstorm — draw three, put two from hand on top in any order.
//   −1  repulse   — return target creature to its owner's hand.
//  −12  oblivion  — exile all cards from target player's library, they shuffle
//                   their hand into their library.
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

const jace = (loyalty: number) =>
    ({ ...mtgCard('jace', 'jace_the_mind_sculptor'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 40 && (s.fields.stack.length > 0 || s.fields.pending_choices.some(c => c.entityId === 'order_triggers')); i++) {
        const pc = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
        if (pc) {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
            continue;
        }
        if (s.fields.pending_choices.length > 0) break;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};
const jc = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'jace')!;

describe('Jace, the Mind Sculptor — four loyalty abilities', () => {
    it('+2 fateseal: peeks the target player\'s top card and may bottom it; loyalty rises to 5', () => {
        let s = makeState({
            deck: { player_2: [mtgCard('t1', 'mountain'), mtgCard('t2', 'forest'), mtgCard('t3', 'swamp')], player_1: [] },
            battlefield: { player_1: [jace(3)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'fateseal', targets: ['player_2'] });
        expect(r.error).toBeUndefined();
        expect(jc(r.state).counters!.loyalty).toBe(5); // paid up front
        s = resolveStack(r.state); // reveal + seal choice
        expect(s.fields.pending_choices.some(c => c.entityId === 'jace_the_mind_sculptor_seal')).toBe(true);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: true } }).state;
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['t2', 't3', 't1']); // t1 bottomed
    });

    it('+2 fateseal: declining to bottom leaves the top card on top', () => {
        let s = makeState({
            deck: { player_2: [mtgCard('t1', 'mountain'), mtgCard('t2', 'forest')], player_1: [] },
            battlefield: { player_1: [jace(3)], player_2: [] } });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'fateseal', targets: ['player_2'] }).state);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state;
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['t1', 't2']); // unchanged order
    });

    it('0 brainstorm: draws three then puts two back on top; net +1 hand, loyalty unchanged', () => {
        let s = makeState({
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'island'), mtgCard('c', 'island'), mtgCard('d', 'island')], player_2: [] },
            battlefield: { player_1: [jace(3)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'brainstorm' });
        expect(r.error).toBeUndefined();
        expect(jc(r.state).counters!.loyalty).toBe(3); // 0 ability — no change
        s = resolveStack(r.state);
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['a', 'b', 'c']); // drew 3
        expect(s.fields.pending_choices.some(c => c.entityId === 'brainstorm_putback')).toBe(true);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { back: ['a', 'b'] } }).state; // a ends topmost
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['c']);          // net +1
        expect(s.fields.deck.player_1!.slice(0, 2).map(c => c.id)).toEqual(['a', 'b']);
    });

    it('−1 repulse: returns a target creature to its OWNER\'s hand; loyalty falls to 2', () => {
        let s = makeState({
            battlefield: { player_1: [jace(3)], player_2: [readyCreature('bear', 'monastery_swiftspear')] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'repulse', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        expect(jc(r.state).counters!.loyalty).toBe(2);
        s = resolveStack(r.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.hand.player_2!.some(c => c.id === 'bear')).toBe(true); // owner's hand
    });

    it('BATCHED −12 oblivion: exiles the WHOLE target library at once, then shuffles their hand into it', () => {
        let s = makeState({
            hand: { player_2: [mtgCard('h1', 'mountain'), mtgCard('h2', 'forest')], player_1: [] },
            deck: { player_2: [mtgCard('L1', 'swamp'), mtgCard('L2', 'plains'), mtgCard('L3', 'island')], player_1: [] },
            battlefield: { player_1: [jace(12)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'oblivion', targets: ['player_2'] });
        expect(r.error).toBeUndefined();
        s = resolveStack(r.state);
        // All three library cards exiled in one snapshot batch — none lost, none duplicated.
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['L1', 'L2', 'L3']);
        // Hand shuffled into the (now-empty-of-originals) library → deck holds exactly the two hand cards.
        expect(s.fields.deck.player_2!.map(c => c.id).sort()).toEqual(['h1', 'h2']);
        expect(s.fields.hand.player_2 ?? []).toHaveLength(0);
    });

    it('loyalty guards: −12 is unpayable at 3, and only one loyalty ability per turn', () => {
        const low = makeState({ battlefield: { player_1: [jace(3)], player_2: [] } });
        expect(act(low, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'oblivion', targets: ['player_2'] }).error)
            .toMatch(/loyalty/i);
        // Once-per-turn latch: a second loyalty activation this turn is refused.
        let s = makeState({ deck: { player_2: [mtgCard('t1', 'mountain')], player_1: [] }, battlefield: { player_1: [jace(3)], player_2: [] } });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'fateseal', targets: ['player_2'] }).state);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state; // clear the seal choice + stack
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'brainstorm' }).error)
            .toMatch(/already activated a loyalty ability/i);
    });
});
