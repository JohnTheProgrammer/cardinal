// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Witchstalker Frenzy — dynamic self reduction from the attacked tracker', () => {
    it('costs {1} less per creature that attacked this turn, even after combat', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('wf', 'witchstalker_frenzy')] },
            battlefield: {
                player_1: [readyCreature('swift', 'monastery_swiftspear'), readyCreature('claw', 'hired_claw')],
                player_2: [readyCreature('blocker', 'hired_claw')],
            },
        });
        const frenzy = () => s.fields.hand.player_2!.find(c => c.id === 'wf')!;
        // Nobody has attacked: full price {3}{R}, unpayable from RR.
        expect(castingCost(s, frenzy(), 'player_2')).toBe('3R');
        expect(act(s, 'EXCHANGE_PRIORITY', 'player_1').error).toBeUndefined();

        s = declareAttackers(s, 'player_1', ['swift', 'claw']).state;
        expect(s.counters.creatures_attacked_this_turn).toBe(2);
        expect(castingCost(s, frenzy(), 'player_2')).toBe('1R'); // {3}{R} − {2}

        // p2 casts it in response to the attack, killing the Swiftspear.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'wf', targets: ['swift'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.counters.floating_mana.player_2).toBe(''); // {1}{R} consumes both R
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // resolves: 5 dmg
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'swift')).toBe(true);
    });
});
