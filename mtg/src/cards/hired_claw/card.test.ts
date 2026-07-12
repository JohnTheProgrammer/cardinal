// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Hired Claw (real oracle: Lizard-attack damage + conditional +1/+1 counter)', () => {
    it('{1}{R}: +1/+1 counter — gated on an opponent losing life this turn, once per turn, and PERMANENT', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRR', player_2: '' },
            battlefield: { player_1: [readyCreature('claw', 'hired_claw')], player_2: [] },
        });
        const claw = () => s.fields.battlefield.player_1!.find(c => c.id === 'claw')!;
        expect(calculatePower(s, claw())).toBe(1);
        expect(calculateToughness(s, claw())).toBe(2); // 1/2, not the old 1/1

        // "Activate only if an opponent lost life this turn" — no life lost yet.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'pump' }).error)
            .toMatch(/lost life/i);

        // An opponent loses life → the ability turns on.
        s.counters.life_lost_this_turn = { player_1: 0, player_2: 3 };
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'pump' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the ability resolves

        expect(calculatePower(s, claw())).toBe(2);     // +1/+1 counter: BOTH raised
        expect(calculateToughness(s, claw())).toBe(3);
        expect(claw().counters!['plus1']).toBe(1);

        // "only once each turn."
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'pump' }).error)
            .toMatch(/already been activated/i);

        // A +1/+1 COUNTER is permanent — it survives cleanup (unlike the old
        // until-end-of-turn buff), though the once-per-turn latch resets.
        s = passUntil(s, 'upkeep', 'player_2');
        expect(calculatePower(s, claw())).toBe(2);
        expect(calculateToughness(s, claw())).toBe(3);
        expect(claw().counters!['activations_pump']).toBe(0);
    });

    it('attack trigger: each attacking Hired Claw deals 1 to the opponent on the stack (batched: two Claws, one DECLARE_ATTACKERS → 2)', () => {
        let s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('c1', 'hired_claw'), readyCreature('c2', 'hired_claw')],
                player_2: [],
            },
        });
        // Register each Claw's attack trigger as battlefield entry would (hand-built
        // creatures carry no effects) — two sources on ONE attack event.
        s.effects = [
            ...(s.effects ?? []),
            { instanceId: 'raid_c1', sourceInstanceId: 'c1', sourceTemplateId: 'hired_claw', kind: 'trigger', key: 'lizard_raid', order: 0 },
            { instanceId: 'raid_c2', sourceInstanceId: 'c2', sourceTemplateId: 'hired_claw', kind: 'trigger', key: 'lizard_raid', order: 1 },
        ];
        s = declareAttackers(s, 'player_1', ['c1', 'c2']).state;

        // Same controller, two simultaneous triggers → the APNAP order choice.
        const order = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
        if (order) {
            const groups = JSON.parse(order.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: groups.map((_, i) => i) } }).state;
        }
        // Both damage abilities are on the stack — respondable, not applied yet.
        expect(s.fields.stack.filter(o => (o.types ?? []).includes('ability'))).toHaveLength(2);
        expect(s.counters.health.player_2).toBe(20);

        // Resolve the stack (bounded, error-checked).
        for (let i = 0; i < 8 && s.fields.stack.length > 0; i++) {
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(res.error).toBeUndefined();
            s = res.state;
        }
        expect(s.counters.health.player_2).toBe(18); // 1 from each Claw
    });

    it('attack trigger keys on "one or more Lizards" — a non-Lizard attack does not fire it', () => {
        let s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'combat_attackers',
            battlefield: {
                // The Claw stays home; a non-Lizard (Grizzly Bears) attacks alone.
                player_1: [readyCreature('claw', 'hired_claw'), readyCreature('bear', 'grizzly_bears')],
                player_2: [],
            },
        });
        s.effects = [
            ...(s.effects ?? []),
            { instanceId: 'raid_claw', sourceInstanceId: 'claw', sourceTemplateId: 'hired_claw', kind: 'trigger', key: 'lizard_raid', order: 0 },
        ];
        s = declareAttackers(s, 'player_1', ['bear']).state;
        expect(s.fields.stack.filter(o => (o.types ?? []).includes('ability'))).toHaveLength(0);
        expect(s.fields.pending_choices.some(c => c.entityId === 'order_triggers')).toBe(false);
    });
});
