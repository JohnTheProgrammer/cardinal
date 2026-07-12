// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('lands-only loop (Phase A deliverable)', () => {
    it('both players can draw, play, and tap lands across several full turns', () => {
        let s = newGame('loop');
        for (let turn = 0; turn < 4; turn++) {
            const pid = s.turnState.activePlayerId!;
            s = passUntil(s, 'main1', pid);
            const land = handIds(s, pid)[0];
            if (land) {
                s = act(s, 'PLAY_LAND', pid, { cardId: land }).state;
                s = act(s, 'ACTIVATE_MANA_ABILITY', pid, { cardId: land }).state;
            }
            // Pass out of the turn (until the other player's upkeep).
            const other = s.players.find(p => p !== pid)!;
            s = passUntil(s, 'upkeep', other);
        }
        // Two turns each: 2 lands apiece, all untapped at their controller's untap.
        expect(s.fields.battlefield.player_1).toHaveLength(2);
        expect(s.fields.battlefield.player_2).toHaveLength(2);
        expect(s.counters.floating_mana.player_1).toBe('');
        expect(s.counters.floating_mana.player_2).toBe('');
    });
});
