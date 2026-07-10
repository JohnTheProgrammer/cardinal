// Per-card oracle test for Council's Judgment (Will of the council vote).
// Shared driver + toolkit come from the MTG test harness.
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} }) as MtgCardInstance;

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 30 && s.fields.stack.length > 0; i++) {
        if (s.fields.pending_choices.length > 0) break;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

// Cast Council's Judgment and resolve until the first (caster's) vote is posted.
const castToVote = (s: MState): MState => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cj' });
    if (cast.error) throw new Error(cast.error);
    const out = resolveStack(cast.state);
    expect(out.fields.pending_choices[0]?.entityId).toBe('councils_judgment_vote');
    expect(out.fields.pending_choices[0]?.counters!.chooser).toBe('player_1');
    return out;
};

describe("Council's Judgment — Will of the council vote", () => {
    it('votes split across two opponent permanents tie 1-1 → BOTH are exiled (one batched resolution)', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' },
            hand: { player_1: [mtgCard('cj', 'councils_judgment')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('a', 'grizzly_bears'), readyCreature('b', 'grizzly_bears')] },
        });
        s = castToVote(s);
        // Caster votes A, opponent votes B → tie → exile each tied-for-most.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { vote: 'a' } }).state;
        expect(s.fields.pending_choices[0]?.counters!.chooser).toBe('player_2');
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { vote: 'b' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect((s.fields.exile.player_2 || []).map(c => c.id).sort()).toEqual(['a', 'b']);
        expect(s.fields.battlefield.player_2 || []).toHaveLength(0);
    });

    it('both voters pile on the same permanent → only that one is exiled', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' },
            hand: { player_1: [mtgCard('cj', 'councils_judgment')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('a', 'grizzly_bears'), readyCreature('b', 'grizzly_bears')] },
        });
        s = castToVote(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { vote: 'a' } }).state;
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { vote: 'a' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect((s.fields.exile.player_2 || []).map(c => c.id)).toEqual(['a']); // only the 2-vote permanent
        expect((s.fields.battlefield.player_2 || []).map(c => c.id)).toEqual(['b']); // b survives
    });

    it("a voter may only vote for a permanent the CASTER doesn't control (not the caster's own)", () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' },
            hand: { player_1: [mtgCard('cj', 'councils_judgment')], player_2: [] },
            battlefield: {
                player_1: [artifact('mine', 'sol_ring')],       // caster's own permanent
                player_2: [readyCreature('a', 'grizzly_bears')],  // opponent's permanent
            },
        });
        s = castToVote(s);
        // Caster cannot vote for their own permanent.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { vote: 'mine' } }).error).toMatch(/caster doesn't control/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { vote: 'a' } }).state;
        // The OPPONENT voter is ALSO bound to a permanent the caster doesn't
        // control: they cannot vote for the caster's Sol Ring...
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { vote: 'mine' } }).error).toMatch(/caster doesn't control/i);
        // ...but may vote for their own creature.
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { vote: 'a' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect((s.fields.exile.player_2 || []).map(c => c.id)).toEqual(['a']);
        expect((s.fields.battlefield.player_1 || []).map(c => c.id)).toEqual(['mine']); // caster's stays
    });

    it('lands do not qualify as vote targets', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' },
            hand: { player_1: [mtgCard('cj', 'councils_judgment')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('isl', 'island'), counters: {} } as MtgCardInstance, readyCreature('a', 'grizzly_bears')] },
        });
        s = castToVote(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { vote: 'isl' } }).error).toMatch(/caster doesn't control/i);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { vote: 'a' } });
        expect(done.error).toBeUndefined();
    });

    it('totality: with no qualifying permanent a null vote is legal and exiles nothing', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' },
            hand: { player_1: [mtgCard('cj', 'councils_judgment')], player_2: [] },
            // Opponent controls only a land; caster controls a creature (off-limits to all voters).
            battlefield: { player_1: [readyCreature('mine', 'grizzly_bears')], player_2: [{ ...mtgCard('isl', 'island'), counters: {} } as MtgCardInstance] },
        });
        s = castToVote(s);
        // A qualifying permanent (one the caster doesn't control) does NOT exist → decline is legal.
        const v1 = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { vote: null } });
        expect(v1.error).toBeUndefined();
        s = v1.state;
        const v2 = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { vote: null } });
        expect(v2.error).toBeUndefined();
        s = v2.state;
        expect(s.fields.exile.player_1 || []).toHaveLength(0);
        expect(s.fields.exile.player_2 || []).toHaveLength(0);
        expect((s.fields.battlefield.player_1 || []).map(c => c.id)).toEqual(['mine']); // untouched
    });
});
