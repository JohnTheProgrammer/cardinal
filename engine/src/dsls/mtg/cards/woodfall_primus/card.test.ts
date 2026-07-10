// Per-card oracle test for Woodfall Primus — {5}{G}{G}{G} 6/6 Trample.
//   ETB: destroy target NONCREATURE permanent (targeted-trigger pattern).
//   Persist: dies with no −1/−1 counter → returns with one; second death sticks.
// Central coverage lives in tests/wave-10l-recursion-batch.test.ts; this file
// audits the class/totality/indestructible guards and adds a BATCHED persist.
import { MState, mtgCard, makeState, act, drainStack, calculatePower, MtgCardInstance } from '../../tests/harness.js';

const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
    ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;

// Pass priority until the stack empties (triggered abilities resolve off it).
const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 20 && s.fields.stack.length > 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

// Cast Woodfall from p1's hand with {5}{G}{G}{G} pre-floated and let it resolve
// onto the battlefield (ETB trigger then resolves, possibly posting its choice).
const castWoodfall = (s: MState): MState => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wf' }).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Woodfall resolves → ETB
    return t;
};

describe('Woodfall Primus — ETB destroy + Persist', () => {
    it('ETB destroys a targeted noncreature permanent through destroyPermanent', () => {
        let s = makeState({ floating: { player_1: 'CCCCCGGG', player_2: '' },
            hand: { player_1: [mtgCard('wf', 'woodfall_primus')], player_2: [] },
            battlefield: { player_2: [{ ...mtgCard('rock', 'island'), counters: { tapped: false } } as MtgCardInstance] } });
        s = castWoodfall(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('woodfall_primus_smash_target');
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } });
        expect(r.error).toBeUndefined();
        s = resolveStack(r.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'rock')).toBe(true);
    });

    it('wrong-class guard: the smash choice rejects a creature target', () => {
        let s = makeState({ floating: { player_1: 'CCCCCGGG', player_2: '' },
            hand: { player_1: [mtgCard('wf', 'woodfall_primus')], player_2: [] },
            // an artifact (legal) plus a creature (illegal) on the opponent's side.
            battlefield: { player_2: [
                { ...mtgCard('rock', 'island'), counters: { tapped: false } } as MtgCardInstance,
                { ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance,
            ] } });
        s = castWoodfall(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('woodfall_primus_smash_target');
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } });
        expect(bad.error).toBeDefined(); // a creature is not a legal noncreature target
        // the land is still an accepted target.
        const ok = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } });
        expect(ok.error).toBeUndefined();
    });

    it('totality: with only creatures on the board the ETB posts no choice and Woodfall enters clean', () => {
        let s = makeState({ floating: { player_1: 'CCCCCGGG', player_2: '' },
            hand: { player_1: [mtgCard('wf', 'woodfall_primus')], player_2: [] },
            battlefield: { player_2: [{ ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance] } });
        s = castWoodfall(s);
        expect(s.fields.pending_choices.length).toBe(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'wf')).toBe(true);
    });

    it('indestructible target survives the destroy (destroyPermanent honors CR 702.12)', () => {
        let s = makeState({ floating: { player_1: 'CCCCCGGG', player_2: '' },
            hand: { player_1: [mtgCard('wf', 'woodfall_primus')], player_2: [] },
            battlefield: { player_2: [{ ...mtgCard('rock', 'island'), counters: { tapped: false, indestructibleCounter: true } } as MtgCardInstance] } });
        s = castWoodfall(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('woodfall_primus_smash_target');
        s = resolveStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } }).state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(true); // indestructible → not destroyed
    });

    it('Persist: dies with no −1/−1 counter → returns with one (5/5), then re-fires its ETB', () => {
        // A noncreature is present, so the persist-return's ETB DOES find a target.
        let s = makeState({ battlefield: {
            player_1: [withCounters(mtgCard('wf', 'woodfall_primus'), { damage: 9 })],
            player_2: [{ ...mtgCard('rock', 'island'), counters: { tapped: false } } as MtgCardInstance] } });
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // lethal-damage SBA → handleDeath persist
        expect(res.error).toBeUndefined();
        s = res.state;
        const wf = s.fields.battlefield.player_1!.find(c => c.entityId === 'woodfall_primus');
        expect(wf).toBeDefined();
        expect(wf!.counters!.plus1).toBe(-1);
        expect(calculatePower(s, wf!)).toBe(5);
        // The persist-returned Woodfall is a new entry → its ETB destroy fires
        // again, posting its target choice during the same SBA resolution.
        expect(s.fields.pending_choices[0]?.entityId).toBe('woodfall_primus_smash_target');
        s = resolveStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } }).state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(false);
    });

    it('Persist only once: a Woodfall already carrying a −1/−1 counter stays dead', () => {
        let s = makeState({ battlefield: { player_1: [withCounters(mtgCard('wf', 'woodfall_primus'), { damage: 9, plus1: -1 })], player_2: [] } });
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'woodfall_primus')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.entityId === 'woodfall_primus')).toBe(true);
    });

    it('BATCHED persist: two Woodfalls die in one SBA sweep and BOTH return with a −1/−1 counter', () => {
        // Sibling deaths compute against one snapshot; each handleDeath must mint
        // a distinct returning entry (no colliding instance ids across firings).
        let s = makeState({ battlefield: { player_1: [
            withCounters(mtgCard('wf1', 'woodfall_primus'), { damage: 9 }),
            withCounters(mtgCard('wf2', 'woodfall_primus'), { damage: 9 }),
        ], player_2: [] } });
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        const back = s.fields.battlefield.player_1!.filter(c => c.entityId === 'woodfall_primus');
        expect(back.length).toBe(2); // both persisted
        for (const wf of back) expect(wf.counters!.plus1).toBe(-1);
        expect(new Set(back.map(c => c.id)).size).toBe(2); // distinct instances
        expect(s.fields.graveyard.player_1!.some(c => c.entityId === 'woodfall_primus')).toBe(false);
    });
});
