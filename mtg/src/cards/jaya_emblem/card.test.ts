// Per-card oracle test for Jaya's emblem. Oracle (emblem):
//   Whenever you cast a red instant or sorcery spell, copy it twice. You may
//   choose new targets for the copies.
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

const emblem = (id: string, owner: string) =>
    ({ id, entityId: 'jaya_emblem', name: 'Emblem — Jaya, Fiery Negotiator', types: ['emblem'], owner }) as unknown as MtgCardInstance;
const copyRedRow = (src: string) =>
    ({ instanceId: `copy_red_${src}`, sourceInstanceId: src, sourceTemplateId: 'jaya_emblem', key: 'copy_red', kind: 'trigger' as const, order: 0 });

// Drive the stack. Records every copy_retarget copy id seen (`seen`). The
// first copy_retarget is redirected to `retargetFirst` if given; the rest keep
// inherited targets. Bounded + error-checked.
function drive(s: MState, opts: { retargetFirst?: string[] } = {}): { state: MState; seen: string[] } {
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            if (pc.entityId === 'copy_retarget') {
                const copyId = pc.counters!.copy as string;
                const isFirst = seen.length === 0;
                seen.push(copyId);
                const answer = isFirst && opts.retargetFirst ? { targets: opts.retargetFirst } : { target: null };
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            break;
        }
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        break;
    }
    return { state: s, seen };
}

describe("Jaya's emblem — copy red instants/sorceries twice", () => {
    it('a red instant is copied twice (two distinct copies): three Bolts hit for 9', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('emb', 'player_1')], player_2: [] } }, effects: [copyRedRow('emb')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        const { state, seen } = drive(cast.state);
        expect(seen).toHaveLength(2);                 // exactly two copies were offered a retarget
        expect(new Set(seen).size).toBe(2);           // distinct ids (no mint collision)
        expect(state.counters.health.player_2).toBe(11); // 3 × 3 damage
    });

    it('does not copy a non-red spell', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('emb', 'player_1')], player_2: [] } }, effects: [copyRedRow('emb')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt' });
        expect(cast.error).toBeUndefined();
        const { seen } = drive(cast.state);
        expect(seen).toHaveLength(0); // no copies, no retarget choices
    });

    it('does not trigger off an OPPONENT\'s red spell', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('emb', 'player_1')], player_2: [] } }, effects: [copyRedRow('emb')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] });
        expect(cast.error).toBeUndefined();
        const { state, seen } = drive(cast.state);
        expect(seen).toHaveLength(0);                 // p1's emblem stays silent for p2's spell
        expect(state.counters.health.player_1).toBe(17); // just the single Bolt
    });

    it('"you may choose new targets": one copy can be redirected to a different target', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('ogre', 'grizzly_bears')] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('emb', 'player_1')], player_2: [] } }, effects: [copyRedRow('emb')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        const { state, seen } = drive(cast.state, { retargetFirst: ['ogre'] });
        expect(seen).toHaveLength(2);
        expect(state.counters.health.player_2).toBe(14);                              // original + one copy = 6 to face
        expect(state.fields.graveyard.player_2!.some(c => c.id === 'ogre')).toBe(true); // redirected copy killed the 2/2
    });

    it('does not copy a red CREATURE spell (only instants and sorceries qualify)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('sw', 'monastery_swiftspear')], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('emb', 'player_1')], player_2: [] } }, effects: [copyRedRow('emb')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sw' });
        expect(cast.error).toBeUndefined();
        expect(drive(cast.state).seen).toHaveLength(0); // creature → no copies
    });

    // BATCHED (spec §4.1a): TWO emblems, ONE red spell — both copy_red triggers
    // fire off the SAME SPELL_CAST snapshot. Each firing mints its own two copies
    // with the uniq=f<index> disambiguator, so all FOUR copy ids stay distinct
    // (no cross-firing seq collision) and four retarget choices are posted.
    it('BATCHED: two emblems both copy one red spell — four distinct copies', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            health: { player_1: 20, player_2: 40 },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('embA', 'player_1'), emblem('embB', 'player_1')], player_2: [] } }, effects: [copyRedRow('embA'), copyRedRow('embB')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        // Two same-controller firings are ordered (order_triggers) before their
        // copies mint, so drive the whole resolution and read the copy ids off
        // the four retarget choices — four DISTINCT ids across both firings.
        const { state, seen } = drive(cast.state);
        expect(seen).toHaveLength(4);
        expect(new Set(seen).size).toBe(4); // no cross-firing seq collision
        expect(state.counters.health.player_2).toBe(25); // 5 Bolts × 3 = 15 off 40
    });
});
