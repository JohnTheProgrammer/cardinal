// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('ACTIVATE_MANA_ABILITY and the mana pool', () => {
    /** p1 at main1 with one Island on the battlefield. */
    function withIsland() {
        let s = passUntil(newGame(), 'main1');
        const landId = handIds(s, 'player_1')[0]!;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: landId }).state;
        return { s, landId };
    }

    it('taps the land and adds its mana to the floating pool', () => {
        const { s, landId } = withIsland();
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: landId });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('U');
        expect(res.state.fields.battlefield.player_1![0]!.counters!.tapped).toBe(true);
    });

    it('rejects tapping an already-tapped land, an opponent tapping it, or a hand card', () => {
        const { s, landId } = withIsland();
        const tapped = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: landId }).state;
        expect(act(tapped, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: landId }).error).toMatch(/already tapped/i);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: landId }).error).toMatch(/priority/i);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: handIds(s, 'player_1')[0]! }).error).toMatch(/not on the battlefield/i);
    });

    it('the mana pool empties when the game moves to the next phase', () => {
        const { s, landId } = withIsland();
        let cur = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: landId }).state;
        expect(cur.counters.floating_mana.player_1).toBe('U');
        cur = passUntil(cur, 'combat_start');
        expect(cur.counters.floating_mana.player_1).toBe(''); // pool emptied on phase change
    });

    it('tapped lands untap at the start of the controller’s next turn', () => {
        const { s, landId } = withIsland();
        let cur = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: landId }).state;
        // Around the horn: p2's turn, then back to p1.
        cur = passUntil(cur, 'main1', 'player_2');
        expect(cur.fields.battlefield.player_1![0]!.counters!.tapped).toBe(true); // still tapped on p2's turn
        cur = passUntil(cur, 'upkeep', 'player_1');
        expect(cur.fields.battlefield.player_1![0]!.counters!.tapped).toBe(false); // untap step ran
    });
});
