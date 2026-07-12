// Per-card oracle test for Dack Fayden (planeswalker). Loyalty abilities go on
// the stack (ACTIVATE_ABILITY → resolve via priority); the +1 posts a discard
// choice, the −6 mints the command-zone emblem whose theft trigger fires on any
// permanent-targeting cast. Shared driver from the harness barrel.
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance, mtgDsl } from '../../tests/harness.js';

describe('Dack Fayden', () => {
    const dackPerm = (id: string, loyalty: number) =>
        ({ ...mtgCard(id, 'dack_fayden'), owner: 'player_1', counters: { loyalty } }) as MtgCardInstance;
    const artifact = (id: string, entityId: string) =>
        ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
    const resolveTop = (s: MState, first = 'player_1', second = 'player_2') =>
        act(act(s, 'EXCHANGE_PRIORITY', first).state, 'EXCHANGE_PRIORITY', second).state;
    // Resolve the stack then answer at most one card choice, bounded.
    const drive = (s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState => {
        for (let i = 0; i < 30; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } break; }
            if (s.fields.stack.length > 0) { const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!); if (r.error) throw new Error(r.error); s = r.state; continue; }
            break;
        }
        return s;
    };

    it('+1 loot: target player draws two, then discards two (loyalty rises to 4)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'shock'), mtgCard('h2', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'mountain'), mtgCard('d2', 'mountain'), mtgCard('d3', 'mountain')], player_2: [] },
            battlefield: { player_1: [dackPerm('dack', 3)], player_2: [] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'dack', abilityKey: 'loot', targets: ['player_1'] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'dack')!.counters!.loyalty).toBe(4); // +1 paid at activation
        s = drive(s, (st, pc) => pc.entityId === 'dack_fayden_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['h1', 'h2'] } }).state : null);
        // Drew d1,d2 (net hand grew by 0 after tossing two): h1/h2 are gone.
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['h1', 'h2']);
    });

    it('+1 loot empty-universe: a target with no hand and empty library draws 0 and discards 0 (no deadlock)', () => {
        let s = makeState({
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [dackPerm('dack', 3)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'dack', abilityKey: 'loot', targets: ['player_1'] }).state;
        s = drive(s, (st, pc) => pc.entityId === 'dack_fayden_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: [] } }).state : null);
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
    });

    it('−2 heist: gain control of a target artifact (loyalty falls to 1)', () => {
        let s = makeState({
            battlefield: { player_1: [dackPerm('dack', 3)], player_2: [artifact('ring', 'sol_ring')] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'dack', abilityKey: 'heist', targets: ['ring'] });
        expect(r.error).toBeUndefined();
        s = resolveTop(r.state);
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('ring');
        expect(s.fields.battlefield.player_2!.map(c => c.id)).not.toContain('ring');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'dack')!.counters!.loyalty).toBe(1); // 3 − 2
    });

    it('−2 heist rejects a non-artifact target', () => {
        const s = makeState({
            battlefield: { player_1: [dackPerm('dack', 3)], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'dack', abilityKey: 'heist', targets: ['bear'] }).error)
            .toMatch(/artifact/i);
    });

    it('−6 emblemize: mints the greatest-thief emblem in the command zone (loyalty to 0)', () => {
        let s = makeState({
            battlefield: { player_1: [dackPerm('dack', 6)], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'dack', abilityKey: 'emblemize' });
        expect(r.error).toBeUndefined();
        s = resolveTop(r.state);
        const emblems = (s.fields.command.player_1 ?? []).filter(c => c.entityId === 'dack_emblem');
        expect(emblems).toHaveLength(1);
        expect(emblems[0]!.types).toContain('emblem');
        // Paying 6 from exactly 6 leaves 0 loyalty → Dack dies to state-based
        // actions; the emblem persists.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'dack')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'dack')).toBe(true);
    });

    it('BATCHED: two thief emblems both fire on ONE permanent-targeting cast → single, non-crashing control grab', () => {
        // Two emblems (two grand_theft sources) resolving off the SAME SPELL_CAST
        // event must not double-apply or collide — the batched simultaneity case.
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shock1', 'shock')], player_2: [] },
            battlefield: {
                player_1: [
                    { ...mtgCard('embA', 'dack_emblem'), owner: 'player_1' } as MtgCardInstance,
                    { ...mtgCard('embB', 'dack_emblem'), owner: 'player_1' } as MtgCardInstance,
                ],
                player_2: [readyCreature('gris', 'griselbrand')], // 7/7: survives the shock, so we observe the theft
            },
        });
        s = { ...s, effects: [
            { instanceId: 'embA_theft', sourceInstanceId: 'embA', sourceTemplateId: 'dack_emblem', kind: 'trigger', key: 'grand_theft', order: 0 },
            { instanceId: 'embB_theft', sourceInstanceId: 'embB', sourceTemplateId: 'dack_emblem', kind: 'trigger', key: 'grand_theft', order: 0 },
        ] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock1', targets: ['gris'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // Resolve the two theft triggers sitting above the shock (order + priority).
        s = drive(s, (st, pc) => pc.entityId === 'order_triggers'
            ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: (JSON.parse(pc.counters!.groups as string) as unknown[]).map((_, gi) => gi) } }).state
            : null);
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('gris'); // stolen exactly once, no crash
        expect(s.fields.battlefield.player_2!.map(c => c.id)).not.toContain('gris');
    });
});
