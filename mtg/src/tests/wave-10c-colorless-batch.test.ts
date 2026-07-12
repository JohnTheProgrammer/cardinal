// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10c colorless batch', () => {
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

    it('Krang: grants haste to your OTHER artifact creatures (a sick Robot can attack)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                readyCreature('krang', 'krang_utrom_warlord'),
                onField('bot', 'robot_2_2_token', { tapped: false, summoningSickness: true, damage: 0 }),
            ], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'w', sourceInstanceId: 'krang', sourceTemplateId: 'krang_utrom_warlord', kind: 'modifier', key: 'warlord', order: 0 },
        ] } as MState;
        // Without Krang's haste grant a summoning-sick creature can't attack; with it, this succeeds.
        const r = declareAttackers(s, 'player_1', ['bot']);
        expect(r.error).toBeUndefined();
        expect(r.state.fields.battlefield.player_1!.find(c => c.id === 'bot')!.counters!.attacking).toBe(true);
    });

});
