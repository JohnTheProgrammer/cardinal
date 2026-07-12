// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('the battlefield-entry chokepoint', () => {
    it('entersTapped def data: a permanent flagged entersTapped arrives tapped', () => {
        // No card in the pre-cube pool enters tapped (first real clients are
        // the Wave 4 lands), so register a minimal synthetic land template —
        // the behavior cache keys on the def object, so a fresh entry misses
        // cleanly. This locks the chokepoint's def-data path until then.
        mtgDsl.cards!.test_tapped_land = {
            id: 'test_tapped_land', name: 'Test Tapped Land', types: ['land'],
            producesMana: 'G', entersTapped: true,
        };
        try {
            let s = makeState({ hand: { player_1: [mtgCard('tland', 'test_tapped_land')], player_2: [] } });
            s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tland' }).state;
            const land = s.fields.battlefield.player_1!.find(c => c.id === 'tland')!;
            expect(land.counters?.tapped).toBe(true);
            // …and it cannot be tapped for mana while already tapped.
            expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tland' }).error).toContain('already tapped');
        } finally {
            delete (mtgDsl.cards as Record<string, unknown>).test_tapped_land;
        }
    });
});
