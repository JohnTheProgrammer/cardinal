// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('choice answer enumeration (the client decision surface)', () => {
    const onField = (id: string, entityId: string) =>
        ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;

    it('a restricted search enumerates each matching card plus the decline arm', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('isl', 'island'), mtgCard('mnt', 'mountain'), mtgCard('pln', 'plains')], player_2: [] },
            battlefield: { player_1: [onField('strand', 'flooded_strand')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'strand', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // search posted
        const offers = availableActions(mtgDsl, s, 'player_1').filter(a => a.type === 'SUBMIT_CHOICE');
        const answers = offers.map(a => a.payload!.answer);
        expect(answers).toContainEqual({ cardId: 'isl' });
        expect(answers).toContainEqual({ cardId: 'pln' });
        expect(answers).not.toContainEqual({ cardId: 'mnt' }); // a Mountain is not a Plains/Island
        expect(answers).toContainEqual({ cardId: null });      // fail to find (CR 701.19)
        // Every offer names the pending choice, so a client can submit it verbatim.
        const choiceId = s.fields.pending_choices[0]!.id;
        expect(offers.every(a => a.payload!.choiceId === choiceId)).toBe(true);
        // The opponent gets no offers on someone else's decision.
        expect(availableActions(mtgDsl, s, 'player_2').filter(a => a.type === 'SUBMIT_CHOICE')).toHaveLength(0);
    });

    it('an unrestricted search enumerates every card and no decline while the library is stocked', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            deck: { player_1: [mtgCard('bolt', 'lightning_bolt'), mtgCard('isl', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('dt', 'demonic_tutor')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const answers = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'SUBMIT_CHOICE').map(a => a.payload!.answer);
        expect(answers).toContainEqual({ cardId: 'bolt' });
        expect(answers).toContainEqual({ cardId: 'isl' });
        expect(answers).not.toContainEqual({ cardId: null }); // you must find
    });

    // ── cleanup_discard: the {discard: string[]} combination space ────────────
    // The answer must name EXACTLY `excess` distinct hand ids as an ARRAY — a
    // shape the generic candidate soup never brews (it only emits single-id /
    // null `discard` variants), so before the authored enumerateAnswers the
    // discarding seat was offered ZERO legal SUBMIT_CHOICE answers and a seat-only
    // client hard-stalled whenever a turn ended over the hand-size limit. This
    // pins that the authored hook now surfaces legal, dispatchable offers.
    const cleanupChoice = (chooser: string, excess: number): MtgCardInstance =>
        ({ id: 'choice_cleanup_test', entityId: 'cleanup_discard', name: 'discard', type: 'choice', counters: { chooser, excess } }) as unknown as MtgCardInstance;
    const cleanupBehavior = mtgDsl.cards!['cleanup_discard'] as unknown as {
        enumerateAnswers: (s: MState, c: MtgCardInstance, pid: string) => unknown[];
        validateAnswer: (s: MState, c: MtgCardInstance, a: unknown, pid: string) => true | string;
    };

    it('cleanup_discard enumerates a legal, dispatchable {discard:[…]} answer (seat no longer stalls)', () => {
        const hand = [mtgCard('h0', 'island'), mtgCard('h1', 'mountain'), mtgCard('h2', 'plains'), mtgCard('h3', 'forest')];
        const s: MState = {
            ...makeState({ hand: { player_1: hand, player_2: [] } }),
            fields: { ...makeState({ hand: { player_1: hand, player_2: [] } }).fields, pending_choices: [cleanupChoice('player_1', 2)] },
        };
        const offers = availableActions(mtgDsl, s, 'player_1').filter(a => a.type === 'SUBMIT_CHOICE');
        expect(offers.length).toBeGreaterThan(0);
        // Every offer names this choice and DISPATCHES cleanly through the reducer.
        for (const a of offers) {
            expect(a.payload!.choiceId).toBe('choice_cleanup_test');
            const ans = a.payload!.answer as { discard: string[] };
            expect(Array.isArray(ans.discard)).toBe(true);
            expect(ans.discard).toHaveLength(2);
            expect(new Set(ans.discard).size).toBe(2); // distinct
            expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: 'choice_cleanup_test', answer: ans }).error).toBeUndefined();
        }
        // C(4,2)=6 combinations, all under the cap → the full space is offered.
        expect(offers).toHaveLength(6);
    });

    it('cleanup_discard enumeration is bounded and every answer validates', () => {
        // excess 0 → exactly the empty-discard answer.
        expect(cleanupBehavior.enumerateAnswers(makeState({ hand: { player_1: [], player_2: [] } }), cleanupChoice('player_1', 0), 'player_1'))
            .toEqual([{ discard: [] }]);
        // A big hand with excess 3 → C(12,3)=220 combos, capped at 50; each a
        // distinct-id array of length 3 that validateAnswer accepts.
        const bigHand = Array.from({ length: 12 }, (_, i) => mtgCard(`c${i}`, 'island'));
        const s = makeState({ hand: { player_1: bigHand, player_2: [] } });
        const choice = cleanupChoice('player_1', 3);
        const answers = cleanupBehavior.enumerateAnswers(s, choice, 'player_1') as { discard: string[] }[];
        expect(answers.length).toBeLessThanOrEqual(50);
        expect(answers.length).toBeGreaterThan(0);
        let bound = 0;
        for (const a of answers) {
            expect(bound++).toBeLessThan(60);
            expect(a.discard).toHaveLength(3);
            expect(new Set(a.discard).size).toBe(3);
            expect(cleanupBehavior.validateAnswer(s, choice, a, 'player_1')).toBe(true);
        }
        // Deterministic: the lexicographic-first combination is the first three ids.
        expect(answers[0]!.discard).toEqual(['c0', 'c1', 'c2']);
    });

    it('the generic candidate soup enumerates unauthored pick-one choices (legend rule)', () => {
        let s = makeState({
            battlefield: { player_1: [
                { ...mtgCard('jaya_old', 'jaya_fiery_negotiator'), counters: { loyalty: 9, activations_loyalty: 0 } },
                { ...mtgCard('jaya_new', 'jaya_fiery_negotiator'), counters: { loyalty: 4, activations_loyalty: 0 } },
            ], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // SBA sweep posts legend_rule
        expect(s.fields.pending_choices[0]!.entityId).toBe('legend_rule');
        const answers = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'SUBMIT_CHOICE').map(a => a.payload!.answer);
        expect(answers).toContainEqual({ keep: 'jaya_old' });
        expect(answers).toContainEqual({ keep: 'jaya_new' });
        // the guard kept ONLY the legal family — no stray soup arms
        expect(answers).toHaveLength(2);
    });
});
