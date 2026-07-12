// Per-card oracle test for Phelia, Exuberant Shepherd. Shared driver + toolkit
// come from the MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, calculatePower } from '../../tests/harness.js';

const herdRow = (pheliaId: string) =>
    ({ instanceId: `herd_${pheliaId}`, sourceInstanceId: pheliaId, sourceTemplateId: 'phelia_exuberant_shepherd', kind: 'trigger', key: 'herd', order: 0 });
// The delayed "return at the next end step" row the fetch choice normally adds.
const returnRow = (cardId: string, pheliaId: string, controller: string) =>
    ({ instanceId: `shepherd_return_${cardId}`, sourceInstanceId: cardId, sourceTemplateId: 'phelia_exuberant_shepherd',
       kind: 'trigger', key: 'shepherd_return', order: 0, counters: { phelia: pheliaId, controller } });

// Resolve the attack trigger onto the fetch choice, then answer it (bound).
const resolveFetch = (s: MState, pick: (choice: any) => string | null): MState => {
    for (let i = 0; i < 20; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc?.entityId?.includes('fetch')) {
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target: pick(pc) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc) return s;
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        return s;
    }
    throw new Error('resolveFetch exceeded its bound');
};

const advanceTo = (s: MState, phaseId: string, pid: string): MState => {
    for (let i = 0; i < 300; i++) {
        if (s.turnState.phaseId === phaseId && s.turnState.activePlayerId === pid) return s;
        const pc = s.fields.pending_choices[0];
        if (pc?.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'cleanup_discard') {
            const chooser = pc.counters!.chooser as string, excess = pc.counters!.excess as number;
            const r = act(s, 'SUBMIT_CHOICE', chooser, { answer: { discard: (s.fields.hand[chooser] || []).slice(0, excess).map(c => c.id) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'declare_attackers') {
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { attackerIds: [] } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'declare_blockers') {
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { blocks: [] } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc) throw new Error(`unexpected pending choice '${pc.entityId}'`);
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error); s = r.state;
    }
    throw new Error(`advanceTo exceeded its bound (${phaseId}/${pid})`);
};

describe('Phelia, Exuberant Shepherd — flash, the attack-blink, and the delayed return', () => {
    it('Flash: castable at instant speed during the opponent\'s turn', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1',
            floating: { player_1: 'WW' },
            hand: { player_1: [mtgCard('ph', 'phelia_exuberant_shepherd')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority to p1
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ph' });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.stack.some(c => c.id === 'ph')).toBe(true);
    });

    it('attacking, exiling your OWN permanent: it returns under your control and Phelia grows', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('ph', 'phelia_exuberant_shepherd'), { ...readyCreature('elf', 'llanowar_elves'), owner: 'player_1' } as any],
                player_2: [],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), herdRow('ph')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['ph']);
        expect(dec.error).toBeUndefined();
        s = resolveFetch(dec.state, () => 'elf');
        expect(s.fields.exile.player_1!.some(c => c.id === 'elf')).toBe(true); // exiled

        s = advanceTo(s, 'end', 'player_1');
        s = drainStack(s); // resolve the delayed return
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'elf')).toBe(true); // back under p1
        const ph = s.fields.battlefield.player_1!.find(c => c.id === 'ph')!;
        expect(ph.counters?.plus1).toBe(1);
        expect(calculatePower(s, ph)).toBe(3); // 2 + a +1/+1 counter
    });

    it('exiling an OPPONENT\'s permanent: it returns under the opponent\'s control, no counter', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('ph', 'phelia_exuberant_shepherd')],
                player_2: [{ ...readyCreature('elf', 'llanowar_elves'), owner: 'player_2' } as any],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), herdRow('ph')] } as MState;
        s = resolveFetch(declareAttackers(s, 'player_1', ['ph']).state, () => 'elf');
        expect(s.fields.exile.player_2!.some(c => c.id === 'elf')).toBe(true);
        s = advanceTo(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'elf')).toBe(true); // returned to owner p2
        const ph = s.fields.battlefield.player_1!.find(c => c.id === 'ph')!;
        expect(ph.counters?.plus1 ?? 0).toBe(0); // did NOT enter under your control
    });

    it('"up to one": declining exiles nothing and registers no return', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ph', 'phelia_exuberant_shepherd')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), herdRow('ph')] } as MState;
        s = resolveFetch(declareAttackers(s, 'player_1', ['ph']).state, () => null);
        expect((s.effects ?? []).some(e => e.key === 'shepherd_return')).toBe(false);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
    });

    it('BATCHED: two delayed-return rows fire on one end step; each finds ITS card, counter to the right Phelia', () => {
        // Directly probes the mana-drain class (f): two returns anchored by
        // distinct exiled-card ids under one END_STEP_BEGAN. `x` (owner p1,
        // exiled by p1's Phelia) returns to p1 and grows Phelia; `y` (owner p2)
        // returns to p2 with no counter.
        let s = makeState({
            phaseId: 'main2',
            battlefield: { player_1: [readyCreature('ph', 'phelia_exuberant_shepherd')], player_2: [] },
            exile: {
                player_1: [{ ...mtgCard('x', 'llanowar_elves'), owner: 'player_1' } as any],
                player_2: [{ ...mtgCard('y', 'llanowar_elves'), owner: 'player_2' } as any],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), returnRow('x', 'ph', 'player_1'), returnRow('y', 'ph', 'player_1')] } as MState;
        s = advanceTo(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'x')).toBe(true); // x → p1
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'y')).toBe(true); // y → p2
        const ph = s.fields.battlefield.player_1!.find(c => c.id === 'ph')!;
        expect(ph.counters?.plus1).toBe(1); // exactly one: only x entered under p1's control
    });
});
