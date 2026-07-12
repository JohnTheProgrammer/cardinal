// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10j: tapped-and-attacking swarms + batch-safe monarch', () => {
    // Pass priority (answering any trigger-ordering choice) until `targetPhase`.
    const runCombat = (s: MState, targetPhase: string): MState => {
        for (let i = 0; i < 40; i++) {
            if (s.turnState.phaseId === targetPhase) return s;
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            if (pc && (pc.entityId === 'declare_attackers' || pc.entityId === 'declare_blockers')) {
                const answer = pc.entityId === 'declare_attackers' ? { attackerIds: [] } : { blocks: [] };
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        throw new Error(`runCombat never reached ${targetPhase}`);
    };

    // ── Forth Eorlingas! (X tokens + the batch-safe monarch payoff) ──────────
    it('batch-safe monarch: several attackers connecting crown you exactly once (no dup crown_steal throw)', () => {
        // The Forth delayed trigger armed + two attackers: the trigger fires
        // once PER connecting attacker, so this is the batch that used to throw
        // on the second crown_steal_row ADD_EFFECT. CLAIM_MONARCH's idempotency
        // makes it one clean crowning.
        let s = makeState({ phaseId: 'combat_attackers', battlefield: {
            player_1: [readyCreature('k1', 'knight_token'), readyCreature('k2', 'knight_token')], player_2: [] } });
        s = { ...s, effects: [
            mtgCrownStealRow('player_1'), // the standing rule (seeded once at construction)
            { instanceId: 'eorlingas_monarch_seed', sourceInstanceId: 'player_1',
              sourceTemplateId: 'forth_eorlingas', kind: 'trigger', key: 'eorlingas_monarch', order: 0,
              counters: { untilEndOfTurn: true } }] } as MState;
        s = declareAttackers(s, 'player_1', ['k1', 'k2']).state;
        s = runCombat(s, 'combat_end'); // through combat_damage: both connect
        expect(s.counters.health.player_2).toBe(16);   // 2×2 combat damage
        expect(s.counters.monarch).toBe('player_1');   // crowned exactly once, no crash
        // The one-time crown-steal rule got wired exactly once.
        expect((s.effects ?? []).filter(e => e.key === 'crown_steal')).toHaveLength(1);
    });
});
