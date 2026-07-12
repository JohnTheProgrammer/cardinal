// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10c red batch', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                    continue;
                }
                const next = onChoice(s, pc);
                if (next) { s = next; continue; }
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    }

    it("\"damage can't be prevented this turn\" switches off protection (non-targeted combat damage)", () => {
        // Red Bonecrusher (4/3) attacks into a Tempest Djinn (0/4) granted
        // protection from red — combat damage isn't targeted, so it reaches the
        // damage step where protection would normally prevent it.
        const protFromRed = (id: string) => ({
            instanceId: `prot_${id}`, sourceInstanceId: 'x', sourceTemplateId: 'x',
            kind: 'permission' as const, key: 'protection_from', order: 0, targetId: id, counters: { color: 'R' },
        });
        const base = makeState({ phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('bone', 'bonecrusher_giant')], player_2: [readyCreature('blk', 'tempest_djinn')] } });
        const withProt = { ...base, effects: [protFromRed('blk')] } as MState;
        const runCombat = (st: MState) => {
            st = declareAttackers(st, 'player_1', ['bone']).state;
            st = act(st, 'EXCHANGE_PRIORITY', 'player_1').state;
            st = act(st, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
            st = declareBlockers(st, 'player_2', [{ blockerId: 'blk', attackerId: 'bone' }]).state;
            st = act(st, 'EXCHANGE_PRIORITY', 'player_1').state;
            st = act(st, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage
            return st;
        };
        // Control: protection prevents the red combat damage — blocker unmarked.
        const ctrl = runCombat(withProt);
        expect(ctrl.fields.battlefield.player_2!.find(c => c.id === 'blk')!.counters!.damage).toBe(0);
        // Window up: prevention is off, so all 4 lands → lethal → blocker dies.
        const windowed = runCombat({ ...withProt, counters: { ...withProt.counters, damage_prevention_off_turn: withProt.turnState.turnNumber } } as MState);
        expect(windowed.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect(windowed.fields.graveyard.player_2!.some(c => c.id === 'blk')).toBe(true);
    });

});
