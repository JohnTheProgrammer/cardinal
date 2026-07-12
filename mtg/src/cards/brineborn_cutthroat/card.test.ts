// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Brineborn Cutthroat — +1/+1 counters from off-turn casts', () => {
    it("grows when its controller casts during an opponent's turn, not on their own", () => {
        // p2's turn: p1 flashes the Cutthroat in, then Shocks during p2's turn.
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UUR', player_2: '' },
            hand: { player_1: [mtgCard('bb', 'brineborn_cutthroat'), mtgCard('sh', 'shock')], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bb' }).state; // flash — 1U
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves; its own cast didn't count
        const bb = () => s.fields.battlefield.player_1!.find(c => c.id === 'bb')!;
        expect(bb().counters!.plus1 ?? 0).toBe(0);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // wait — priority is with active p2
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['player_2'] }).state;
        s = drainStack(s, () => null); // the growth trigger now resolves off the stack (CR 603.3); shock itself stays unresolved
        expect(bb().counters!.plus1).toBe(1); // trigger fired at settle of the CAST
        expect(calculatePower(s, bb())).toBe(3);   // 2 + 1
        expect(calculateToughness(s, bb())).toBe(2); // 1 + 1
    });
});
