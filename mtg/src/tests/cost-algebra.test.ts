// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('cost algebra', () => {
    it('adds and reduces costs, shaving generic only', () => {
        expect(addCosts('1U', '4')).toBe('5U');
        expect(addCosts('U', '1U')).toBe('1UU');
        expect(addCosts('R', '')).toBe('R');
        expect(reduceGeneric('3R', 2)).toBe('1R');
        expect(reduceGeneric('3R', 5)).toBe('R');   // floor: generic to 0
        expect(reduceGeneric('1U', 1)).toBe('U');   // colored never reduced
        expect(reduceGeneric('2', 2)).toBe('');     // fully free
    });
});
