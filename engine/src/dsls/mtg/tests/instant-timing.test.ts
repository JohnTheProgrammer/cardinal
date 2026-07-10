// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('instant timing', () => {
    it('an instant is castable on an opponent’s turn, outside a main phase', () => {
        // p1's upkeep; p1 passes, giving p2 priority mid-phase.
        let s = makeState({ phaseId: 'upkeep',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('shock', 'shock')] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;

        const res = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shock', targets: ['player_1'] });
        expect(res.error).toBeUndefined();

        // Resolve it: both players pass.
        s = act(res.state, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.counters.health.player_1).toBe(18);
        expect(s.turnState.phaseId).toBe('upkeep'); // resolved without leaving the phase
    });
});
