// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('MTG setup (libraries and opening hands)', () => {
    it('shuffles, deals 7-card hands, and starts at upkeep with active-player priority', () => {
        const s = newGame();
        expect(s.fields.hand.player_1).toHaveLength(7);
        expect(s.fields.hand.player_2).toHaveLength(7);
        expect(s.fields.deck.player_1).toHaveLength(13);
        expect(s.fields.deck.player_2).toHaveLength(13);
        expect(s.turnState.phaseId).toBe('upkeep'); // untap auto-advances
        expect(s.counters.priority).toBe('player_1');
    });

    it('is deterministic in the seed and the shuffle actually permutes', () => {
        const a = newGame('det');
        const b = newGame('det');
        expect(handIds(a, 'player_1')).toEqual(handIds(b, 'player_1'));
        // A different seed deals a different hand (all cards are Islands, but ids differ by deck position).
        const c = newGame('det-2');
        expect(handIds(c, 'player_1')).not.toEqual(handIds(a, 'player_1'));
    });

    it('the starting player skips the first draw step; the second player draws', () => {
        let s = newGame();
        s = passUntil(s, 'main1'); // through p1's upkeep + draw
        expect(s.fields.hand.player_1).toHaveLength(7); // no first-turn draw (CR 103.8a)

        s = passUntil(s, 'main1', 'player_2'); // through the rest of p1's turn + p2's upkeep/draw
        expect(s.fields.hand.player_2).toHaveLength(8); // p2 does draw
        expect(s.fields.deck.player_2).toHaveLength(12);
    });
});
