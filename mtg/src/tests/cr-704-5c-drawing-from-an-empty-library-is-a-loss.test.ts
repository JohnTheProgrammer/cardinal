// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('CR 704.5c — drawing from an empty library is a loss', () => {
    it('the draw step against an empty library ends the game via the SBA sweep', () => {
        // p2's upkeep, empty libraries: both pass → draw step → p2 attempts the
        // draw, finds nothing, and the next state-based sweep hands p1 the game.
        let s = makeState({ activePlayerId: 'player_2', phaseId: 'upkeep' });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        s = res.state;

        expect(s.counters.decked.player_2).toBe(true);
        expect(s.counters.game_over).toBe(true);
        expect(s.counters.winner).toBe('player_1');
        expect(act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).error).toMatch(/game is over/i);
    });
});
