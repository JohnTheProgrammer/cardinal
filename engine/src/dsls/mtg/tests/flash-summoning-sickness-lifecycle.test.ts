// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('flash + summoning sickness lifecycle', () => {
    it('a creature flashed in on the opponent’s end step attacks in its controller’s next combat', () => {
        // p2's end step; p1 holds Spectral Sailor (flash) and a floating U.
        let s = makeState({ activePlayerId: 'player_2', phaseId: 'end',
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('sailor', 'spectral_sailor')], player_2: [] },
            // The walk crosses p1's draw step — an empty library would now be
            // a decking loss (CR 704.5c), so p1 brings one.
            deck: { player_1: [mtgCard('fl_lib1', 'island'), mtgCard('fl_lib2', 'island')], player_2: [] } });

        // p2 passes; p1 flashes the Sailor in at instant speed on p2's turn.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sailor' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield

        const sailor = () => s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!;
        expect(sailor().counters!.summoningSickness).toBe(true); // fresh — can't attack yet

        // Pass through cleanup into p1's turn: untap clears the sickness ("under
        // your control since your most recent turn began"), and the Sailor swings.
        s = passUntil(s, 'combat_attackers', 'player_1');
        expect(sailor().counters!.summoningSickness).toBe(false);

        const declared = declareAttackers(s, 'player_1', ['sailor']);
        expect(declared.error).toBeUndefined();
        s = declared.state;
        s = passUntil(s, 'combat_damage', 'player_1');
        expect(s.counters.health.player_2).toBe(19); // 1 power, unblocked
    });
});
