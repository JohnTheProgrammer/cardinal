// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('PLAY_LAND', () => {
    it('moves the land to the battlefield untapped and consumes the turn allowance', () => {
        let s = passUntil(newGame(), 'main1');
        const landId = handIds(s, 'player_1')[0]!;

        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: landId });
        expect(res.error).toBeUndefined();
        s = res.state;

        const land = s.fields.battlefield.player_1!.find(c => c.id === landId)!;
        expect(land).toBeDefined();
        expect(land.counters!.tapped).toBe(false);
        expect(s.counters.lands_played_this_turn.player_1).toBe(1);
        expect(s.fields.hand.player_1).toHaveLength(6);
        // Playing a land is an action: the consecutive-pass count resets.
        expect(s.counters.consecutive_passes).toBe(0);
    });

    it('enforces one land per turn', () => {
        let s = passUntil(newGame(), 'main1');
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: handIds(s, 'player_1')[0]! }).state;
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: handIds(s, 'player_1')[0]! });
        expect(res.error).toMatch(/already played the maximum number of lands/i);
    });

    it('the allowance resets next turn (playable again in a later main phase)', () => {
        let s = passUntil(newGame(), 'main1');
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: handIds(s, 'player_1')[0]! }).state;
        // All the way around to p1's next main1.
        s = passUntil(s, 'main1', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        expect(s.counters.lands_played_this_turn.player_1).toBe(0);
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: handIds(s, 'player_1')[0]! });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.battlefield.player_1).toHaveLength(2);
    });

    it('is restricted to a main phase of your own turn, holding priority', () => {
        const atUpkeep = newGame(); // p1 holds priority at upkeep
        const landId = handIds(atUpkeep, 'player_1')[0]!;
        expect(act(atUpkeep, 'PLAY_LAND', 'player_1', { cardId: landId }).error).toMatch(/main phase/i);

        // At p1's main1, pass priority to p2 (still p1's turn): p2 holds priority
        // but it isn't p2's turn, and p1 no longer holds priority.
        let s = passUntil(newGame(), 'main1');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'PLAY_LAND', 'player_2', { cardId: handIds(s, 'player_2')[0]! }).error).toMatch(/own turn/i);
        expect(act(s, 'PLAY_LAND', 'player_1', { cardId: handIds(s, 'player_1')[0]! }).error).toMatch(/priority/i);
    });
});
