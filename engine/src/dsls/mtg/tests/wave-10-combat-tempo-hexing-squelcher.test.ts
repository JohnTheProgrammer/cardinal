// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10 Combat & tempo — Hexing Squelcher', () => {
    it("its own spell can't be countered (protected on the stack)", () => {
        const s = makeState({
            priority: 'player_2',
            floating: { player_1: '', player_2: 'UUUUU' },
            hand: { player_2: [mtgCard('fow', 'force_of_will')] },
            stack: [{ ...mtgCard('hex', 'hexing_squelcher'), counters: { controller: 'player_1' } } as MtgCardInstance],
        });
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'fow', targets: ['hex'] }).error).toMatch(/can't be countered/i);
    });

});
