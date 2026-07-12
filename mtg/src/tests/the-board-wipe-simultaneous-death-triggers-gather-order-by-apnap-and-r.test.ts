// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('the board wipe: simultaneous death triggers gather, order by APNAP, and resolve LIFO', () => {
    const untappedLand = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false } });
    /** Cast a creature/sorcery and resolve it (registers triggers). */
    function castAndResolve(s: MState, pid: string, cardId: string, other: string): MState {
        s = act(s, 'CAST_SPELL', pid, { cardId }).state;
        s = act(s, 'EXCHANGE_PRIORITY', pid).state;
        s = act(s, 'EXCHANGE_PRIORITY', other).state;
        return s;
    }

    it("APNAP across players: NAP's trigger goes on top, so the Spirit arrives before the drains", () => {
        // P1 (active for the wipe) controls Blood Artist; P2 controls Doomed
        // Traveler. Day of Judgment kills both in ONE batch. Blood Artist —
        // dead itself — fires TWICE from the graveyard (its own death AND the
        // Traveler's: the look-back rule), the Traveler fires once. APNAP: the
        // active player's two drains stack first (after their controller
        // orders them), the Traveler's afterlife lands on top and resolves
        // FIRST — the Spirit is born at full life totals.
        let s = makeState({
            hand: { player_1: [mtgCard('ba', 'blood_artist'), mtgCard('doj', 'day_of_judgment')], player_2: [mtgCard('dt', 'doomed_traveler')] },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')], player_2: [mtgCard('qd1', 'island'), mtgCard('qd2', 'island')] },
            battlefield: {
                player_1: [untappedLand('sw', 'swamp'), untappedLand('w1', 'plains'), untappedLand('w2', 'plains'),
                           untappedLand('w3', 'plains'), untappedLand('w4', 'plains')],
                player_2: [untappedLand('w5', 'plains')],
            },
        });
        // Turn 1 (p1): tap Swamp + a Plains, cast Blood Artist ({1}{B}).
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sw' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'w1' }).state;
        s = castAndResolve(s, 'player_1', 'ba', 'player_2');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ba')).toBe(true);

        // Turn 2 (p2): Doomed Traveler on their own turn.
        s = passUntil(s, 'main1', 'player_2');
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'w5' }).state;
        s = castAndResolve(s, 'player_2', 'dt', 'player_1');
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'dt')).toBe(true);

        // Turn 3 (p1): four Plains → Day of Judgment.
        s = passUntil(s, 'main1', 'player_1');
        for (const w of ['w1', 'w2', 'w3', 'w4']) s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: w }).state;
        s = castAndResolve(s, 'player_1', 'doj', 'player_2');

        // Both creatures died; P1 (AP) must order their TWO drain firings.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ba')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'dt')).toBe(true);
        expect(s.fields.pending_choices[0]!.entityId).toBe('order_triggers');
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_1');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: [0, 1] } }).state;

        // AP's drains below, NAP's afterlife ON TOP — it resolves first.
        expect(s.fields.stack.map(c => c.entityId))
            .toEqual(['blood_artist_drain', 'blood_artist_drain', 'doomed_traveler_afterlife']);
        // "Target player" is chosen as each drain stacks (FIFO answers).
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.entityId === 'traveler_spirit')).toBe(true);
        expect(s.counters.health.player_2).toBe(20); // born before any drain

        // Then the two posthumous drains: one per creature that died.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18);
        expect(s.counters.health.player_1).toBe(22);
    });

    it('within one player: THREE simultaneous firings pose the stacking-order choice (CR 603.3b)', () => {
        // P1 controls BOTH: the wipe fires Blood Artist twice (two deaths) and
        // the Traveler once — three groups, one owner, one ordering choice.
        let s = makeState({});
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'BWWWWWW', player_2: '' } } } as MState;
        s.fields.hand.player_1 = [mtgCard('ba', 'blood_artist'), mtgCard('dt', 'doomed_traveler'), mtgCard('doj', 'day_of_judgment')];

        s = castAndResolve(s, 'player_1', 'ba', 'player_2');
        s = castAndResolve(s, 'player_1', 'dt', 'player_2');
        s = castAndResolve(s, 'player_1', 'doj', 'player_2'); // the wipe

        expect(s.fields.pending_choices[0]!.entityId).toBe('order_triggers');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: [0, 0, 1] } }).error)
            .toMatch(/permutation of 0\.\.2/i);

        // Groups (firing order): drain(BA died), drain(DT died), afterlife.
        // Choose [2, 0, 1]: afterlife stacks FIRST → both drains resolve
        // before the Spirit exists.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: [2, 0, 1] } }).state;
        expect(s.fields.stack.map(c => c.entityId))
            .toEqual(['doomed_traveler_afterlife', 'blood_artist_drain', 'blood_artist_drain']);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;

        for (let i = 0; i < 2; i++) {
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        expect(s.counters.health.player_2).toBe(18); // both drains landed
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'traveler_spirit')).toBe(false);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'traveler_spirit')).toBe(true);
    });

    it("Blood Artist alone: its OWN death triggers the drain (look-back, 'Blood Artist or another creature')", () => {
        let s = makeState({});
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'BWWWWW', player_2: '' } } } as MState;
        s.fields.hand.player_1 = [mtgCard('ba', 'blood_artist'), mtgCard('doj', 'day_of_judgment')];
        s = castAndResolve(s, 'player_1', 'ba', 'player_2');
        s = castAndResolve(s, 'player_1', 'doj', 'player_2');

        expect(s.fields.stack.map(c => c.entityId)).toEqual(['blood_artist_drain']);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(19);
        expect(s.counters.health.player_1).toBe(21);
        // One posthumous firing, then the sweep took the effect — never a
        // graveyard that keeps draining.
        expect((s.effects ?? []).some(e => e.key === 'drain')).toBe(false);
    });

    it("the drain's life GAIN honors Screaming Nemesis's brand (first life-gain client)", () => {
        let s = makeState({});
        s = { ...s, counters: { ...s.counters,
            floating_mana: { player_1: 'BWWWWW', player_2: '' },
            cant_gain_life: { player_1: true, player_2: false } } } as MState;
        s.fields.hand.player_1 = [mtgCard('ba', 'blood_artist'), mtgCard('doj', 'day_of_judgment')];
        s = castAndResolve(s, 'player_1', 'ba', 'player_2');
        s = castAndResolve(s, 'player_1', 'doj', 'player_2');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(19); // the loss still happens
        expect(s.counters.health.player_1).toBe(20); // the gain is branded away
    });
});
