// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Screaming Nemesis — dealt-damage trigger, reflected through the stack', () => {
    it('reflects the damage at a chosen OTHER target via a respondable ability, and brands the player', () => {
        // p2 casts the Nemesis on their own turn; p1 later shocks it.
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'R', player_2: 'RRR' },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [mtgCard('nem', 'screaming_nemesis')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'nem' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'nem')).toBe(true);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pass to p1
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['nem'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock resolves → 2 dealt → choice
        s = drainStack(s); // the dealt-damage trigger now resolves off the stack (CR 603.3) before posting its choice

        expect(s.fields.pending_choices).toHaveLength(1);
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2');
        // "Any OTHER target": the Nemesis itself is refused.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { target: 'nem' } }).error)
            .toMatch(/other target/i);

        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { target: 'player_1' } }).state;
        // The reflection is ON THE STACK — respondable, not instantaneous.
        expect(s.fields.stack).toHaveLength(1);
        expect(s.counters.health.player_1).toBe(20);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // reflection resolves
        expect(s.counters.health.player_1).toBe(18);              // took the reflected 2
        expect(s.counters.cant_gain_life.player_1).toBe(true);    // branded for the rest of the game
        const nem = s.fields.battlefield.player_2!.find(c => c.id === 'nem')!;
        expect(nem.counters!.damage).toBe(2); // the 3/3 survives, wounded
    });
});
