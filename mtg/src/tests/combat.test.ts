// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('combat', () => {
    /** p1's declare-attackers step with given boards. */
    // Enter the declare-attackers step THROUGH the engine (from beginning of
    // combat) so combat_attackers.onEnter posts the declare_attackers choice —
    // the turn-based declaration the tests then answer via declareAttackers().
    const combatState = (p1Board: MtgCardInstance[], p2Board: MtgCardInstance[]) => {
        let s = makeState({ phaseId: 'combat_start', battlefield: { player_1: p1Board, player_2: p2Board } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_attackers (declare_attackers pending)
        return s;
    };

    it('an unblocked attacker taps, and hits the defending player at the damage step', () => {
        let s = combatState([readyCreature('spear', 'monastery_swiftspear')], []);
        s = declareAttackers(s, 'player_1', ['spear']).state;
        expect(s.fields.battlefield.player_1![0]!.counters!.tapped).toBe(true); // attacking taps

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers step (declare_blockers pending)
        s = declareBlockers(s, 'player_2', []).state;      // defender declares no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage step (damage dealt on entry)

        expect(s.turnState.phaseId).toBe('combat_damage');
        expect(s.counters.health.player_2).toBe(19); // 1 power to the face

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_end
        // DURING the end-of-combat step it is still an attacker (CR 511.3);
        // the marks clear AS THE STEP ENDS (onExit).
        expect(s.turnState.phaseId).toBe('combat_end');
        expect(s.fields.battlefield.player_1![0]!.counters!.attacking).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → main2
        expect(s.fields.battlefield.player_1![0]!.counters!.attacking).toBe(false);
    });

    it('after blocks are declared the ACTIVE player receives priority first (CR 509.4a)', () => {
        let s = combatState([readyCreature('claw', 'hired_claw')], [readyCreature('sailor', 'spectral_sailor')]);
        s = declareAttackers(s, 'player_1', ['claw']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers; declare_blockers pending (chooser p2)
        expect(s.fields.pending_choices[0]!.entityId).toBe('declare_blockers');
        s = declareBlockers(s, 'player_2', [{ blockerId: 'sailor', attackerId: 'claw' }]).state;
        // The attacker, not the defender who just declared, gets the first window.
        expect(s.counters.priority).toBe('player_1');
        // And the defender genuinely can't act first: their pass is rejected.
        expect(act(s, 'EXCHANGE_PRIORITY', 'player_2').error).toMatch(/does not have priority/i);
    });

    it('a blocked attacker fights the blocker: simultaneous damage, mutual lethal kills both', () => {
        // 1/1 vanilla (Elvish Mystic) attacks, 1/1 Sailor blocks (flying can block non-flyers).
        let s = combatState([readyCreature('claw', 'elvish_mystic')], [readyCreature('sailor', 'spectral_sailor')]);
        s = declareAttackers(s, 'player_1', ['claw']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers step: defender declares at once (CR 509)

        s = declareBlockers(s, 'player_2', [{ blockerId: 'sailor', attackerId: 'claw' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // active player gets priority first (CR 509.4a)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage step

        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0); // both died to the SBA
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'claw')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
        expect(s.counters.health.player_2).toBe(20); // blocked: no face damage
    });

    it('partial combat damage survives the turn only until cleanup wears it off', () => {
        // 1/1 vanilla (Elvish Mystic) attacks into a 1/2 Swiftspear block: spear takes 1, survives.
        let s = combatState([readyCreature('claw', 'elvish_mystic')], [readyCreature('spear', 'monastery_swiftspear')]);
        s = declareAttackers(s, 'player_1', ['claw']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers: defender declares immediately
        s = declareBlockers(s, 'player_2', [{ blockerId: 'spear', attackerId: 'claw' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // active player gets priority first (CR 509.4a)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // damage: claw dies, spear at 1

        const spear = s.fields.battlefield.player_2!.find(c => c.id === 'spear')!;
        expect(spear.counters!.damage).toBe(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'claw')).toBe(true);

        // Pass to end of turn: cleanup clears the marked damage.
        s = passUntil(s, 'upkeep', 'player_2');
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'spear')!.counters!.damage).toBe(0);
    });

    it('flying: a grounded creature cannot block a flyer', () => {
        let s = combatState([readyCreature('sailor', 'spectral_sailor')], [readyCreature('claw', 'hired_claw')]);
        s = declareAttackers(s, 'player_1', ['sailor']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers: declare_blockers pending

        expect(declareBlockers(s, 'player_2', [{ blockerId: 'claw', attackerId: 'sailor' }]).error)
            .toMatch(/flying/i);
    });

    it('haste attacks through summoning sickness; a sick creature without haste cannot', () => {
        const sickSpear = { ...mtgCard('spear', 'monastery_swiftspear'), counters: { tapped: false, summoningSickness: true, damage: 0 } };
        const sickClaw = { ...mtgCard('claw', 'hired_claw'), counters: { tapped: false, summoningSickness: true, damage: 0 } };
        const s = combatState([sickSpear, sickClaw], []);

        expect(declareAttackers(s, 'player_1', ['claw']).error).toMatch(/summoning sickness/i);
        expect(declareAttackers(s, 'player_1', ['spear']).error).toBeUndefined(); // haste
    });

    it('CR 508: the attackers step opens with the active player able to declare at once — no pass first', () => {
        const s = combatState([readyCreature('spear', 'monastery_swiftspear')], []);
        // The step opens with the declare_attackers choice pending for the
        // active player — the declaration is the FIRST action of the step, a
        // turn-based action that precedes any priority round.
        expect(s.turnState.phaseId).toBe('combat_attackers');
        expect(s.fields.pending_choices[0]!.entityId).toBe('declare_attackers');
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_1');
        expect(declareAttackers(s, 'player_1', ['spear']).error).toBeUndefined();
    });

    it('CR 509: the blockers step is a turn-based action for the DEFENDER — the active player has no window until blocks are declared', () => {
        let s = combatState([readyCreature('claw', 'hired_claw')], [readyCreature('sailor', 'spectral_sailor')]);
        s = declareAttackers(s, 'player_1', ['claw']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers step

        // The step opens with the declare_blockers choice pending for the
        // DEFENDER; the game is frozen, so the active player can't sneak an
        // action in before blocks (the CR 509 turn-based action).
        expect(s.turnState.phaseId).toBe('combat_blockers');
        expect(s.fields.pending_choices[0]!.entityId).toBe('declare_blockers');
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2');
        expect(act(s, 'EXCHANGE_PRIORITY', 'player_1').error).toBeTruthy();

        // Blocks are the first thing that happens; afterwards the active player
        // gets the first response window (CR 509.4a), still in the blockers step.
        s = declareBlockers(s, 'player_2', [{ blockerId: 'sailor', attackerId: 'claw' }]).state;
        expect(s.turnState.phaseId).toBe('combat_blockers'); // declaring does not skip the response window
        expect(s.counters.priority).toBe('player_1'); // active player's post-blocks window
    });

    it('with no attackers declared, the blockers and damage steps are skipped (CR 508.8)', () => {
        let s = combatState([readyCreature('spear', 'monastery_swiftspear')], [readyCreature('sailor', 'spectral_sailor')]);
        s = declareAttackers(s, 'player_1', []).state; // attack with nothing
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // combat_attackers ends → routes past blockers/damage
        expect(s.turnState.phaseId).toBe('combat_end');
        expect(s.counters.health.player_2).toBe(20); // no combat damage
    });

    it('declaration guards: tapped attackers, double declaration, and wrong-player blocks are rejected', () => {
        const tapped = { ...mtgCard('spear', 'monastery_swiftspear'), counters: { tapped: true, summoningSickness: false, damage: 0 } };
        const s1 = combatState([tapped], []);
        expect(declareAttackers(s1, 'player_1', ['spear']).error).toMatch(/tapped/i);

        let s2 = combatState([readyCreature('a', 'hired_claw'), readyCreature('b', 'hired_claw')], []);
        s2 = declareAttackers(s2, 'player_1', ['a']).state;
        // The declaration choice is one-shot: a second declaration is rejected
        // (the choice is gone, so there's nothing to answer). Raw submit — do NOT
        // re-inject the choice via the helper.
        expect(act(s2, 'SUBMIT_CHOICE', 'player_1', { answer: { attackerIds: ['b'] } }).error).toBeTruthy();

        // The active player cannot answer the DEFENDER's block choice: advance to
        // blockers, then player_1 trying to submit it is rejected.
        s2 = act(s2, 'EXCHANGE_PRIORITY', 'player_1').state;
        s2 = act(s2, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers, declare_blockers pending (chooser p2)
        expect(declareBlockers(s2, 'player_1', []).error).toBeTruthy();
    });
});
