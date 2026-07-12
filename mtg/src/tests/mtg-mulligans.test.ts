// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('MTG mulligans', () => {
    /** A fresh settled game with the opening mulligan choices still pending. */
    function pregame(seed = 'mtg-mull') {
        const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(
            mtgDsl, seed, 2,
            { player_1: { decks: { main: Array(20).fill('island') } }, player_2: { decks: { main: Array(20).fill('mountain') } } },
        );
        return settleState(mtgDsl, raw).state;
    }
    const answer = (s: MState, a: Record<string, unknown>, pid?: string) => {
        const c = s.fields.pending_choices[0]!;
        return act(s, 'SUBMIT_CHOICE', pid ?? (c.counters!.chooser as string), { choiceId: c.id, answer: a });
    };

    test('onSetup seeds one mulligan choice per player in APNAP order; the freeze holds everything', () => {
        const s0 = pregame();
        // Pregame rests at the engine's reserved 'setup' phase — mulligans
        // happen during setup, not inside turn 0's phases.
        expect(s0.turnState.phaseId).toBe('setup');
        expect(s0.fields.pending_choices).toHaveLength(2);
        expect(s0.fields.pending_choices.map(c => c.entityId)).toEqual(['mulligan', 'mulligan']);
        expect(s0.fields.pending_choices[0]!.counters!.chooser).toBe(s0.turnState.activePlayerId);

        // No special pregame guard: the standard choice freeze rejects play.
        expect(act(s0, 'EXCHANGE_PRIORITY', s0.counters.priority!).error).toMatch(/Waiting/);
        // FIFO: the second player cannot answer before the first.
        const nap = s0.players.find(p => p !== s0.turnState.activePlayerId)!;
        expect(answer(s0, { keep: true, bottom: [] }, nap).error).toMatch(/decision, not/);
    });

    test('both keep → choices clear and normal play resumes', () => {
        const s0 = pregame();
        const s1 = answer(s0, { keep: true, bottom: [] }).state;
        expect(s1.fields.pending_choices).toHaveLength(1);
        const s2 = answer(s1, { keep: true, bottom: [] }).state;
        expect(s2.fields.pending_choices).toHaveLength(0);
        expect(act(s2, 'EXCHANGE_PRIORITY', s2.counters.priority!).error).toBeUndefined();
    });

    test('mulligan: shuffle up, draw a fresh 7, and the next round is re-posted at the back', () => {
        const s0 = pregame();
        const ap = s0.turnState.activePlayerId!;
        const handBefore = (s0.fields.hand[ap] ?? []).map(c => c.id);
        const deckBefore = (s0.fields.deck[ap] ?? []).length;

        const s1 = answer(s0, { mulligan: true }).state;
        expect(s1.fields.hand[ap]).toHaveLength(7);
        expect(s1.fields.deck[ap]).toHaveLength(deckBefore);
        expect(s1.counters.mulligans_taken[ap]).toBe(1);
        expect((s1.fields.hand[ap] ?? []).map(c => c.id).join(',')).not.toBe(handBefore.join(','));
        // Announce-in-rounds: the OTHER player decides next; ap's redecision queues behind.
        expect(s1.fields.pending_choices).toHaveLength(2);
        expect(s1.fields.pending_choices[0]!.counters!.chooser).not.toBe(ap);
        expect(s1.fields.pending_choices[1]!.counters!.chooser).toBe(ap);
    });

    test('keeping after N mulligans owes exactly N cards to the library bottom', () => {
        let s = pregame();
        const ap = s.turnState.activePlayerId!;
        const nap = s.players.find(p => p !== ap)!;
        s = answer(s, { mulligan: true }).state;          // ap round 1
        s = answer(s, { keep: true, bottom: [] }, nap).state; // nap keeps
        s = answer(s, { mulligan: true }).state;          // ap round 2
        expect(s.counters.mulligans_taken[ap]).toBe(2);

        const hand = s.fields.hand[ap]!;
        expect(answer(s, { keep: true, bottom: [hand[0]!.id] }).error).toMatch(/exactly 2/);
        expect(answer(s, { keep: true, bottom: ['nonsense', hand[0]!.id] }).error).toMatch(/not in your hand/);

        const deckBefore = s.fields.deck[ap]!.length;
        const bottomed = [hand[0]!.id, hand[1]!.id];
        const s2 = answer(s, { keep: true, bottom: bottomed }).state;
        expect(s2.fields.hand[ap]).toHaveLength(5);
        const deck = s2.fields.deck[ap]!;
        expect(deck).toHaveLength(deckBefore + 2);
        expect(deck.slice(-2).map(c => c.id).sort()).toEqual([...bottomed].sort()); // bottom = END
        expect(s2.fields.pending_choices).toHaveLength(0);
    });

    test('a keep with the wrong shape or a stale bottom count is rejected', () => {
        const s0 = pregame();
        expect(answer(s0, {}).error).toMatch(/mulligan: true|keep: true/);
        expect(answer(s0, { keep: true, bottom: ['x'] }).error).toMatch(/exactly 0/);
    });
});
