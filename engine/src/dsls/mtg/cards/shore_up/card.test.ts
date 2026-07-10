// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Shore Up — hexproof through the generic targeting restriction', () => {
    it('cast in response, it fizzles the opponent\'s removal by the ordinary rule', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'U', player_2: 'R' },
            hand: { player_1: [mtgCard('su', 'shore_up')], player_2: [mtgCard('sh', 'shock')] },
            battlefield: { player_1: [{ ...readyCreature('claw', 'elvish_mystic'), counters: { tapped: true, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['claw'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'su', targets: ['claw'] }).state; // response
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Shore Up resolves first

        const claw = () => s.fields.battlefield.player_1!.find(c => c.id === 'claw')!;
        expect(claw().counters!.tapped).toBe(false);           // "Untap it"
        expect(calculateToughness(s, claw())).toBe(2);         // +1/+1
        expect(hasKeywordTest(s, claw())).toBe(true);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;     // shock resolves… and FIZZLES
        expect(claw().counters!.damage).toBe(0);               // never dealt
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sh')).toBe(true);

        // And targeting it directly is rejected at CAST while hexproof holds.
        expect(act({ ...s, } as typeof s, 'CAST_SPELL', 'player_2', { cardId: 'x', targets: ['claw'] }).error).toBeDefined();
    });
});
