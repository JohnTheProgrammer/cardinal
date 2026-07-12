// Per-card oracle test for Phyrexian Metamorph. Covers the enter-as-a-copy
// choice: copy a creature (gains its P/T + the artifact rider), copy a
// noncreature artifact, the "stay a 0/0" decline, the validate guards, and two
// Metamorphs coexisting as independent copies (distinct artifact_too rows).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, currentTypes, MtgCardInstance } from '../../tests/harness.js';

describe('Phyrexian Metamorph — enter as a copy of any artifact or creature', () => {
    // Cast the Metamorph in `hand[player_1]` and resolve it onto the battlefield,
    // returning the state with its `mirror` choice pending.
    // Pass priority (answering order_triggers) until the given card's mirror
    // choice is pending — the spell resolves, enters, then the enter-copy
    // trigger resolves off the stack (CR 603.3) and posts the choice.
    const driveToMirror = (s: MState): MState => {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'phyrexian_metamorph_mirror') return s;
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc) throw new Error(`unexpected pending choice '${pc.entityId}'`);
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error); s = r.state;
        }
        throw new Error('mirror choice never posted');
    };
    const castToMirror = (s: MState): MState => {
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'meta' });
        if (cast.error) throw new Error(cast.error);
        return driveToMirror(cast.state);
    };

    it('copies a creature: gains the copy P/T and is an artifact in addition', () => {
        let s = castToMirror(makeState({
            floating: { player_1: 'UUUU' }, // {3}{U}
            hand: { player_1: [mtgCard('meta', 'phyrexian_metamorph')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')] },
        }));
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const meta = s.fields.battlefield.player_1!.find(c => c.id === 'meta')!;
        expect(meta).toBeDefined();
        expect(meta.name).toBe('Grizzly Bears');
        expect(calculatePower(s, meta)).toBe(2);
        expect(calculateToughness(s, meta)).toBe(2);
        expect(currentTypes(s, meta)).toEqual(expect.arrayContaining(['creature', 'artifact']));
    });

    it('copies a noncreature artifact: becomes that artifact (still an artifact, not a creature)', () => {
        let s = castToMirror(makeState({
            floating: { player_1: 'UUUU' },
            hand: { player_1: [mtgCard('meta', 'phyrexian_metamorph')] },
            battlefield: { player_1: [mtgCard('bomb', 'aether_spellbomb')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')] },
        }));
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bomb' } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const meta = s.fields.battlefield.player_1!.find(c => c.id === 'meta')!;
        expect(meta.name).toBe('Aether Spellbomb');
        expect(currentTypes(s, meta)).toContain('artifact');
        expect(currentTypes(s, meta)).not.toContain('creature');
    });

    it('DECLINE (target: null): enters as a 0/0 with no copy and dies to state-based actions', () => {
        // Choosing not to copy leaves a 0/0 creature; SBA then puts it in the
        // graveyard (CR 704.5f). This is the rules-correct decline outcome.
        let s = castToMirror(makeState({
            floating: { player_1: 'UUUU' },
            hand: { player_1: [mtgCard('meta', 'phyrexian_metamorph')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')] },
        }));
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'meta')).toBe(false); // 0/0 died
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'meta')).toBe(true);
    });

    it('validate: rejects copying itself, a nonexistent id, or a noncreature nonartifact (a land)', () => {
        const s = castToMirror(makeState({
            floating: { player_1: 'UUUU' },
            hand: { player_1: [mtgCard('meta', 'phyrexian_metamorph')] },
            battlefield: { player_1: [mtgCard('land', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')] },
        }));
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'meta' } }).error).toMatch(/itself/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ghost' } }).error).toMatch(/battlefield/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'land' } }).error).toMatch(/artifact or creature/i);
    });

    it('two Metamorphs copy the same creature independently (distinct copies, no modifier-id collision)', () => {
        // Enter-copy is a per-entity PERMANENT_ENTERED event, so the two shells
        // cannot co-fire off one event; they resolve sequentially. Assert that
        // both become full 2/2 artifact copies and each carries its OWN
        // artifact_too modifier row (id keyed by shell), never colliding.
        let s = castToMirror(makeState({
            floating: { player_1: 'UUUUUUUU' },
            hand: { player_1: [mtgCard('meta', 'phyrexian_metamorph'), mtgCard('meta2', 'phyrexian_metamorph')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')] },
        }));
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } }).state);
        // Second Metamorph — cast, resolve, copy the same bear.
        const cast2 = act(s, 'CAST_SPELL', 'player_1', { cardId: 'meta2' });
        expect(cast2.error).toBeUndefined();
        const t = driveToMirror(cast2.state);
        const r2 = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } });
        expect(r2.error).toBeUndefined();
        s = drainStack(r2.state);
        for (const id of ['meta', 'meta2']) {
            const c = s.fields.battlefield.player_1!.find(x => x.id === id)!;
            expect(calculatePower(s, c)).toBe(2);
            expect(currentTypes(s, c)).toContain('artifact');
        }
        const metalRows = (s.effects ?? []).filter(e =>
            e.sourceTemplateId === 'phyrexian_metamorph' && (e.sourceInstanceId === 'meta' || e.sourceInstanceId === 'meta2'));
        expect(metalRows.map(e => e.sourceInstanceId).sort()).toEqual(['meta', 'meta2']); // one rider each
        expect(new Set(metalRows.map(e => e.instanceId)).size).toBe(metalRows.length); // distinct ids, no collision
    });
});
