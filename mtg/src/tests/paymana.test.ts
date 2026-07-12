// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('payMana', () => {
    it('pays colored requirements first, then generic left-to-right', () => {
        expect(payMana('RR', '1R')).toBe('');
        expect(payMana('RRU', '1R')).toBe('U'); // R for {R}, leftmost R for {1}
        expect(payMana('UR', '2')).toBe('');
        expect(payMana('UUR', 'U')).toBe('UR');
    });
    it('returns null when the cost is unpayable', () => {
        expect(payMana('U', 'R')).toBeNull();
        expect(payMana('R', '1R')).toBeNull();
        expect(payMana('', '1')).toBeNull();
    });
});
