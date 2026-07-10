// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('the semantic damage pipeline', () => {
    it('spell damage flows DAMAGE_TARGET → DAMAGE_DEALT, and lethal death is a CREATURE_DIED event', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('claw', 'hired_claw')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['claw'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_2');

        expect(res.delta.some(a => a.type === 'DAMAGE_TARGET')).toBe(true);
        expect(res.delta.some(a => a.type === 'DAMAGE_DEALT')).toBe(true);
        expect(res.delta.some(a => a.type === 'CREATURE_DIED')).toBe(true);
        expect(res.state.fields.graveyard.player_2!.some(c => c.id === 'claw')).toBe(true);
    });
});
