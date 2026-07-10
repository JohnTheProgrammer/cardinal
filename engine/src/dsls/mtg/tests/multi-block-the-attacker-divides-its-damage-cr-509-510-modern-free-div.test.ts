// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('multi-block — the attacker divides its damage (CR 509/510, modern free division)', () => {
    /** Swiftspear (1/2) attacks; two Hired Claws (1/1) gang-block. Advances to
     *  the damage step, where the division choice is pending for the attacker. */
    function withPendingDivision() {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('swift', 'monastery_swiftspear')],
                player_2: [readyCreature('claw1', 'elvish_mystic'), readyCreature('claw2', 'elvish_mystic')],
            },
        });
        s = declareAttackers(s, 'player_1', ['swift']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_blockers
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const blocks = declareBlockers(s, 'player_2', [
            { blockerId: 'claw1', attackerId: 'swift' },
            { blockerId: 'claw2', attackerId: 'swift' },
        ]);
        expect(blocks.error).toBeUndefined(); // two blockers on one attacker is legal now
        s = blocks.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // active player gets priority first (CR 509.4a)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_damage, choice posted
        expect(s.turnState.phaseId).toBe('combat_damage');
        expect(s.fields.pending_choices).toHaveLength(1);
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_1'); // the ATTACKER divides
        return s;
    }

    it('the division must be exact, to real blockers, chosen by the attacker', () => {
        const s = withPendingDivision();
        // No damage has landed yet — the whole batch waits on the division.
        expect(s.fields.battlefield.player_2!.every(c => (c.counters!.damage ?? 0) === 0)).toBe(true);

        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { assignments: {} } }).error)
            .toMatch(/decision/i); // defender doesn't divide
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { swift: { claw1: 1, claw2: 1 } } } }).error)
            .toMatch(/exactly 1/i); // power 1 — can't assign 2
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { swift: {} } } }).error)
            .toMatch(/exactly 1/i); // …or 0
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { swift: { nope: 1 } } } }).error)
            .toMatch(/not blocking/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: {} } }).error)
            .toMatch(/missing damage division/i);
    });

    it('damage stays simultaneous: the attacker kills its chosen blocker WHILE dying to the pile', () => {
        let s = withPendingDivision();
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { swift: { claw2: 1 } } } });
        expect(done.error).toBeUndefined();
        s = done.state;

        // One batch: claw2 took 1 (dies), claw1 took 0 (survives untouched),
        // and the Swiftspear took 1+1 return damage (dies) — mutual kill.
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'claw2')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'swift')).toBe(true);
        const claw1 = s.fields.battlefield.player_2!.find(c => c.id === 'claw1')!;
        expect(claw1.counters!.damage).toBe(0);
        expect(s.counters.health.player_2).toBe(20); // blocked — nothing got through
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('a single blocker never poses the choice — the division is forced', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('swift', 'monastery_swiftspear')],
                player_2: [readyCreature('claw1', 'elvish_mystic')],
            },
        });
        s = declareAttackers(s, 'player_1', ['swift']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = declareBlockers(s, 'player_2', [{ blockerId: 'claw1', attackerId: 'swift' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // active player gets priority first (CR 509.4a)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_damage, auto batch
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'claw1')).toBe(true); // took the forced 1
    });

    it("one creature still can't block two attackers (CR 509.1a)", () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('swift', 'monastery_swiftspear'), readyCreature('sailor', 'spectral_sailor')],
                player_2: [readyCreature('claw1', 'hired_claw')],
            },
        });
        s = declareAttackers(s, 'player_1', ['swift', 'sailor']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(declareBlockers(s, 'player_2', [
            { blockerId: 'claw1', attackerId: 'swift' },
            { blockerId: 'claw1', attackerId: 'sailor' },
        ]).error).toMatch(/only block one attacker/i);
    });
});
