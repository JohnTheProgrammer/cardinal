// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10g eternalize (Fanatic of Rhonas)', () => {
    function drive(s: MState): MState {
        for (let i = 0; i < 30; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    }

    it('Eternalize is sorcery-speed: rejected with a non-empty stack', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            graveyard: { player_1: [mtgCard('fan', 'fanatic_of_rhonas')], player_2: [] },
            stack: [mtgCard('spell', 'shock')],
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fan', abilityKey: 'eternalize', payment: {} }).error)
            .toMatch(/sorcer|stack|main phase/i);
    });
});
