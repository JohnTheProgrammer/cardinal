// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('CR 510.1c — a blocked attacker whose blockers die deals no combat damage', () => {
    it('killing the blocker in response does not let the attacker through', () => {
        // p1 attacks with Swiftspear (1/2 haste); p2 blocks with Hired Claw
        // (1/1); p1 Shocks the Claw dead before damage. The Swiftspear stays
        // BLOCKED: nobody takes combat damage.
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('shock', 'shock')], player_2: [] },
            battlefield: {
                // A Mountain rides along: mana pools empty between steps
                // (CR 500.4), so the Shock must be paid for INSIDE the
                // declare-blockers step, not floated in advance.
                player_1: [readyCreature('swift', 'monastery_swiftspear'),
                           { ...mtgCard('mtn', 'mountain'), counters: { tapped: false } }],
                player_2: [readyCreature('claw', 'hired_claw')],
            },
        });
        const swift = () => s.fields.battlefield.player_1!.find(c => c.id === 'swift')!;
        s = declareAttackers(s, 'player_1', ['swift']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_blockers, p1 priority
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // p2's window to block
        s = declareBlockers(s, 'player_2', [{ blockerId: 'claw', attackerId: 'swift' }]).state;

        // The attacker is now marked blocked — stickily, on the attacker itself.
        expect(swift().counters!.blocked).toBe(true);

        // p2 passes; p1 taps for mana and Shocks the blocker dead before damage.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mtn' }).state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock', targets: ['claw'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock resolves, claw dies
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'claw')).toBe(true);

        // Both pass into combat damage: the blocked attacker deals NOTHING.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_damage
        expect(s.turnState.phaseId).toBe('combat_damage');
        expect(s.counters.health.player_2).toBe(20);       // no damage to the player
        expect(swift().counters!.damage).toBe(0);          // and none back

        // The mark clears as combat ends, like attacking/blocking.
        s = passUntil(s, 'main2');
        expect(swift().counters!.blocked).toBe(false);
    });

    it('control: the same attack unblocked connects for its power', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('swift', 'monastery_swiftspear')], player_2: [] },
        });
        s = declareAttackers(s, 'player_1', ['swift']).state;
        s = passUntil(s, 'combat_damage');
        expect(s.counters.health.player_2).toBe(19);
    });
});
