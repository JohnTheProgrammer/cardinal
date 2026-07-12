// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('trample — lethal to blockers, excess through (Monstrous Rage)', () => {
    it('the Rage makes a 1/2 a trampling 4/3; the division demands lethal before excess', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('mr', 'monstrous_rage')], player_2: [] },
            battlefield: {
                // Mana pools empty between steps (CR 500.4): the Rage is paid
                // for by tapping INSIDE the blockers step.
                player_1: [readyCreature('swift', 'monastery_swiftspear'),
                           { ...mtgCard('mtn', 'mountain'), counters: { tapped: false } }],
                player_2: [readyCreature('claw', 'elvish_mystic')],
            },
        });
        s = declareAttackers(s, 'player_1', ['swift']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = declareBlockers(s, 'player_2', [{ blockerId: 'claw', attackerId: 'swift' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mtn' }).state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mr', targets: ['swift'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Rage resolves: +2/+0 + Role (+1/+1, trample)

        const swift = () => s.fields.battlefield.player_1!.find(c => c.id === 'swift')!;
        expect(calculatePower(s, swift())).toBe(4);      // 1 + 2 (pump) + 1 (Role)
        expect(calculateToughness(s, swift())).toBe(3);  // 2 + 1 (Role)

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage step: trampler divides
        expect(s.turnState.phaseId).toBe('combat_damage');
        expect(s.fields.pending_choices).toHaveLength(1);

        // Excess to the player without lethal to the blocker: refused.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { swift: { player_2: 4 } } } }).error)
            .toMatch(/lethal/i);
        // Lethal (1) to the Claw, 3 tramples through.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { swift: { claw: 1, player_2: 3 } } } }).state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'claw')).toBe(true);
        expect(s.counters.health.player_2).toBe(17);
        expect(swift().counters!.damage).toBe(1); // the Claw hit back before dying (simultaneous)
    });
});
