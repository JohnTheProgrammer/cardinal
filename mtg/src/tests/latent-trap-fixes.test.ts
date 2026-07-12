// Regression tests for two latent (dormant but load-bearing) traps in the MTG
// DSL core — see docs/patterns.md ("Extra combat phase") and the buried
// graveyard-trigger pass in src/dsls/mtg/index.ts.
//
// TRAP 1 — a `CARD_PUT_INTO_GRAVEYARD` trigger authored `looksBack: true` used
//   to fire in BOTH the registered-row pass (looksBack bypasses the
//   graveyard-liveness gate) AND the companion buried pass, minting the same
//   ability id off the same entity_seq snapshot → PLACE_ENTITY duplicate-id
//   crash. The buried pass now skips looksBack triggers.
// TRAP 2 — the extra-combat debit fired on the FIRST combat's entry whenever
//   extra_combats > 0, so an extra combat GRANTED before combat (an
//   Aggravated-Assault-style main-phase grant) was eaten and silently lost. The
//   debit is now tied to the reroute (combat_reentry latch), so the first
//   combat never consumes a grant.

import { MState, mtgCard, makeState, act, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl } from './harness.js';
import { mintAbilityOnStack, abilityTemplateId } from '../index.js';

// ─── TRAP 1: buried-graveyard trigger double-fire ────────────────────────────

describe('Latent trap 1 — looksBack CARD_PUT_INTO_GRAVEYARD trigger fires exactly once', () => {
    // A synthetic creature whose CARD_PUT_INTO_GRAVEYARD trigger is authored
    // looksBack: true and MINTS AN ABILITY (the crash path — two mints of the
    // same id collide). A registered trigger row makes the registered-row pass
    // fire it, so pre-fix both passes fired.
    const LB = 'test_lb_gy_trap';
    const LB_PING = abilityTemplateId(LB, 'ping'); // 'test_lb_gy_trap_ping'
    // A NON-looksBack twin: fires purely from the buried pass (its sole liveness
    // mechanism) — the regression guard that the buried pass still works.
    const NLB = 'test_nlb_gy_trap';
    const NLB_PING = abilityTemplateId(NLB, 'ping');

    const mkTriggerCard = (id: string, pingId: string, looksBack: boolean): MtgCardDef => ({
        id, name: id, types: ['creature'], power: 1, toughness: 1,
        triggers: {
            ping: {
                on: 'CARD_PUT_INTO_GRAVEYARD',
                ...(looksBack ? { looksBack: true } : {}),
                handle: (state, self, action, index) => {
                    if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                    const owner = action.payload?.toPlayerId as string | undefined;
                    if (!owner) return [];
                    return mintAbilityOnStack(state, pingId, self.id, owner, [], index);
                },
            },
        },
    } as MtgCardDef);
    const mkPing = (id: string): MtgCardDef =>
        ({ id, name: id, types: ['ability'], resolveEffect: () => [] } as MtgCardDef);

    // The registered looksBack trigger row (what the buried pass must NOT duplicate).
    const pingRow = (id: string, templateId: string) => ({
        instanceId: `${id}_pingrow`, sourceInstanceId: id, sourceTemplateId: templateId,
        kind: 'trigger' as const, key: 'ping', order: 0,
    });
    const dying = (id: string, templateId: string): MtgCardInstance =>
        ({ ...mtgCard(id, templateId), counters: { tapped: false, summoningSickness: false, damage: 5 } } as MtgCardInstance);

    beforeAll(() => {
        mtgDsl.cards![LB] = mkTriggerCard(LB, LB_PING, true);
        mtgDsl.cards![LB_PING] = mkPing(LB_PING);
        mtgDsl.cards![NLB] = mkTriggerCard(NLB, NLB_PING, false);
        mtgDsl.cards![NLB_PING] = mkPing(NLB_PING);
    });
    afterAll(() => {
        delete mtgDsl.cards![LB];
        delete mtgDsl.cards![LB_PING];
        delete mtgDsl.cards![NLB];
        delete mtgDsl.cards![NLB_PING];
    });

    it('a looksBack graveyard trigger fires EXACTLY once and does not crash on the duplicate-id backstop', () => {
        let s = makeState({
            battlefield: { player_1: [dying('lb', LB)], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), pingRow('lb', LB)] } as MState;
        // The settle detects lethal damage → dies → CARD_PUT_INTO_GRAVEYARD.
        // Pre-fix: registered pass + buried pass both minted `LB_PING` off the
        // same entity_seq with uniq 0 → PLACE_ENTITY threw.
        let res!: ReturnType<typeof act>;
        expect(() => { res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); }).not.toThrow();
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'lb')).toBe(true);
        // Exactly one ability on the stack — fired once (by the registered pass).
        expect(s.fields.stack.filter(c => c.entityId === LB_PING)).toHaveLength(1);
    });

    it('BATCHED: two looksBack creatures die in one settle → two firings, distinct ids, no crash', () => {
        let s = makeState({
            battlefield: { player_1: [dying('lb1', LB), dying('lb2', LB)], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), pingRow('lb1', LB), pingRow('lb2', LB)] } as MState;
        let res!: ReturnType<typeof act>;
        // The mints happen inside this settle — pre-fix the SECOND (buried-pass)
        // mint of the same id threw here, before any ordering choice was posted.
        expect(() => { res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); }).not.toThrow();
        expect(res.error).toBeUndefined();
        s = res.state;
        // Two same-controller firings ⇒ an order_triggers choice; answering it
        // lands both abilities on the stack (identity order).
        const oc = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
        expect(oc).toBeDefined();
        const groups = JSON.parse(oc!.counters!.groups as string) as unknown[];
        res = act(s, 'SUBMIT_CHOICE', oc!.counters!.chooser as string, { answer: { order: groups.map((_, i) => i) } });
        expect(res.error).toBeUndefined();
        s = res.state;
        const pings = s.fields.stack.filter(c => c.entityId === LB_PING);
        expect(pings).toHaveLength(2);
        expect(new Set(pings.map(c => c.id)).size).toBe(2); // distinct mint ids — no collision
    });

    it('REGRESSION: a normal (non-looksBack) graveyard trigger still fires exactly once via the buried pass', () => {
        // No registered row at all — the buried pass is its ONLY liveness path,
        // so the looksBack skip must not touch it.
        let s = makeState({
            battlefield: { player_1: [dying('nlb', NLB)], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'nlb')).toBe(true);
        expect(s.fields.stack.filter(c => c.entityId === NLB_PING)).toHaveLength(1);
    });
});

// ─── TRAP 2: main-phase extra-combat grant no longer silently eaten ──────────

describe('Latent trap 2 — extra combat granted before combat survives', () => {
    // Drive priority/turn-based choices forward, counting how many times we
    // ENTER combat_start, until we reach post-combat main2. Bounded + error-checked.
    function combatStartVisitsToMain2(start: MState): { visits: number; end: MState } {
        let s = start;
        let visits = 0;
        let prev: string | null = null;
        for (let i = 0; i < 400; i++) {
            const phase = s.turnState.phaseId;
            if (phase === 'combat_start' && prev !== 'combat_start') visits++;
            if (phase === 'main2') return { visits, end: s };
            prev = phase;
            const choice = s.fields.pending_choices[0];
            if (choice?.entityId === 'declare_attackers') {
                const res = act(s, 'SUBMIT_CHOICE', choice.counters!.chooser as string, { answer: { attackerIds: [] } });
                expect(res.error).toBeUndefined(); s = res.state; continue;
            }
            if (choice?.entityId === 'declare_blockers') {
                const res = act(s, 'SUBMIT_CHOICE', choice.counters!.chooser as string, { answer: { blocks: [] } });
                expect(res.error).toBeUndefined(); s = res.state; continue;
            }
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(res.error).toBeUndefined(); s = res.state;
        }
        throw new Error('combatStartVisitsToMain2: never reached main2');
    }

    it('an extra combat GRANTED in main1 produces TWO combat phases (grant not eaten by the first)', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1', priority: 'player_1' });
        // Simulate a main-phase Aggravated-Assault-style grant.
        s = { ...s, counters: { ...s.counters, extra_combats: { player_1: 1, player_2: 0 } } };
        const { visits, end } = combatStartVisitsToMain2(s);
        expect(visits).toBe(2);                         // first combat + the extra
        expect(end.counters.extra_combats.player_1).toBe(0); // debited exactly once
    });

    it('an extra combat GRANTED during combat (FOMO-style) yields exactly ONE extra combat', () => {
        // First combat's entry has already happened (we start mid-combat). The
        // grant lands after it, so combat_end reroutes once, the re-entry debits.
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers', priority: 'player_1' });
        s = { ...s, counters: { ...s.counters, extra_combats: { player_1: 1, player_2: 0 } } };
        const { visits, end } = combatStartVisitsToMain2(s);
        expect(visits).toBe(1);                         // only the extra combat's entry (first already passed)
        expect(end.counters.extra_combats.player_1).toBe(0);
    });

    it('no extra combat granted → exactly one combat, nothing debited', () => {
        const s = makeState({ activePlayerId: 'player_1', phaseId: 'main1', priority: 'player_1' });
        const { visits, end } = combatStartVisitsToMain2(s);
        expect(visits).toBe(1);
        expect(end.counters.extra_combats.player_1).toBe(0);
        expect(end.counters.combat_reentry).toBe(false);
    });
});
