// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('double strike — the first-strike combat damage step (Manifold Mouse + Rockface rally)', () => {
    /** Cast a Manifold Mouse, rally it (haste), and walk into combat with the
     *  mode choice pending. */
    function intoCombat() {
        let s = makeState({
            floating: { player_1: 'RRR', player_2: '' },
            hand: { player_1: [mtgCard('mouse', 'manifold_mouse')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('rv', 'rockface_village'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mouse' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // mouse resolves (sick)
        // Rally: +1/+0 and HASTE — sorcery-speed activation in main1.
        const rally = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'rv', abilityKey: 'rally', targets: ['mouse'] });
        expect(rally.error).toBeUndefined();
        s = rally.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // rally ability resolves
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // main1 → combat_start: trigger fires
        s = drainStack(s); // the combat_start trigger now resolves off the stack (CR 603.3) before posting its choice
        expect(s.turnState.phaseId).toBe('combat_start');
        expect(s.fields.pending_choices).toHaveLength(1);  // the mode choice
        return s;
    }

    it('an unblocked double striker deals its damage in BOTH steps', () => {
        let s = intoCombat();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'doubleStrike', target: 'mouse' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // grant ability resolves
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_attackers
        s = declareAttackers(s, 'player_1', ['mouse']).state; // haste!
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → FIRST-STRIKE damage step (it exists!)
        expect(s.turnState.phaseId).toBe('combat_damage_first');
        expect(s.counters.health.player_2).toBe(18); // first hit: power 2 (1 + rally)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → regular damage step
        expect(s.turnState.phaseId).toBe('combat_damage');
        expect(s.counters.health.player_2).toBe(16); // second hit
    });

    it('a first-strike kill silences the blocker before it can strike back', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('m2', 'manifold_mouse')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('m1', 'manifold_mouse')],
                player_2: [readyCreature('claw', 'elvish_mystic')],
            },
        });
        // Cast a second Mouse so ITS trigger registers; the ready one attacks.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'm2' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_start, mode choice
        s = drainStack(s); // the combat_start trigger now resolves off the stack (CR 603.3) before posting its choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'doubleStrike', target: 'm1' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // grant resolves on m1
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → attackers
        s = declareAttackers(s, 'player_1', ['m1']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = declareBlockers(s, 'player_2', [{ blockerId: 'claw', attackerId: 'm1' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // active player gets priority first (CR 509.4a)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → first-strike step: m1 deals 1, claw DIES

        expect(s.fields.graveyard.player_2!.some(c => c.id === 'claw')).toBe(true);
        const m1 = () => s.fields.battlefield.player_1!.find(c => c.id === 'm1')!;
        expect(m1().counters!.damage).toBe(0); // the blocker never got to swing

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → regular step: blocked, blockers dead, no trample
        expect(s.counters.health.player_2).toBe(20); // nothing got through
        expect(m1().counters!.damage).toBe(0);
    });
});
