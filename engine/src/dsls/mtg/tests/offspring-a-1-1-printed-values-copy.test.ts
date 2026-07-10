// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('offspring — a 1/1 printed-values copy', () => {
    it('paying the offspring cost mints a 1/1 copy alongside the 1/2 parent', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('mouse', 'manifold_mouse')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mouse', options: ['offspring'] }).state;
        expect(s.counters.floating_mana.player_1).toBe(''); // {1}{R} + {2}
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;

        const copies = s.fields.battlefield.player_1!.filter(c => c.entityId === 'manifold_mouse');
        expect(copies).toHaveLength(2);
        const token = copies.find(c => (c as { isToken?: boolean }).isToken)!;
        const parent = copies.find(c => !(c as { isToken?: boolean }).isToken)!;
        expect(calculatePower(s, token)).toBe(1);
        expect(calculateToughness(s, token)).toBe(1);  // printed override
        expect(calculateToughness(s, parent)).toBe(2); // the original 1/2
    });
});
