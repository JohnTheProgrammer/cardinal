// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Etali, Primal Conqueror // Primal Sickness', () => {
    const bf1 = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id);
    const inExile = (s: MState, pid: string, id: string) => (s.fields.exile[pid] || []).find(c => c.id === id);

    it('{9}{G/P} transform paid via LIFE (phyrexianLife) flips to the 11/11 indestructible back face', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCCCC', player_2: '' }, // {9}
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_conqueror')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'etali', abilityKey: 'ascend', payment: { phyrexianLife: 1 } });
        expect(res.error).toBeUndefined();
        s = res.state;
        // 2 life per phyrexian pip, paid at activation; the ability then waits on the stack.
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.stack).toHaveLength(1);
        expect(s.counters.floating_mana.player_1).toBe(''); // {9} paid from the pool

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → transform
        const etali = bf1(s, 'etali')!;
        expect(etali.entityId).toBe('etali_primal_sickness');
        expect(mtgDsl.cards![etali.entityId]!.power).toBe(11);
        expect(mtgDsl.cards![etali.entityId]!.toughness).toBe(11);
        expect(mtgDsl.cards![etali.entityId]!.indestructible).toBe(true);
    });

    it('{9}{G/P} transform paid with GREEN mana (phyrexian pip as {G}, no life) also flips it', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCCCCG', player_2: '' }, // {9}{G}
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_conqueror')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'etali', abilityKey: 'ascend' }).state;
        expect(s.counters.health.player_1).toBe(20); // no life — the pip was paid with {G}
        expect(s.counters.floating_mana.player_1).toBe(''); // {9}{G} drained
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(bf1(s, 'etali')!.entityId).toBe('etali_primal_sickness');
    });

    it('"Activate only as a sorcery" — rejected while the stack is non-empty', () => {
        const s = makeState({
            floating: { player_1: 'CCCCCCCCC', player_2: '' },
            stack: [mtgCard('dummy', 'shock')],
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_conqueror')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'etali', abilityKey: 'ascend', payment: { phyrexianLife: 1 } }).error)
            .toMatch(/stack is empty/i);
    });

    it("\"Activate only as a sorcery\" — rejected on an opponent's turn even holding priority", () => {
        const s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'CCCCCCCCC', player_2: '' },
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_conqueror')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'etali', abilityKey: 'ascend', payment: { phyrexianLife: 1 } }).error)
            .toMatch(/your own turn/i);
    });

    it('a phyrexian payment with insufficient life is rejected by the guard', () => {
        const s = makeState({
            health: { player_1: 1, player_2: 20 },
            floating: { player_1: 'CCCCCCCCC', player_2: '' },
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_conqueror')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'etali', abilityKey: 'ascend', payment: { phyrexianLife: 1 } }).error)
            .toMatch(/life/i);
    });

    it('ETB: EACH player exiles down to a nonland; the stopping nonland is {0}-castable by Etali\'s controller (own AND across owners)', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCRR', player_2: '' }, // {5}{R}{R}
            hand: { player_1: [mtgCard('etali', 'etali_primal_conqueror')], player_2: [] },
            deck: {
                player_1: [mtgCard('l1', 'island'), mtgCard('l2', 'island'), mtgCard('mine', 'shock')],
                player_2: [mtgCard('m1', 'mountain'), mtgCard('theirs', 'shock')],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'etali' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Etali resolves + enters; ETB trigger onto the stack
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ETB resolves → each player exiles down to a nonland

        // The lands ahead of the nonland were exiled; the nonland stops the walk.
        expect(inExile(s, 'player_1', 'l1')).toBeDefined();
        expect(inExile(s, 'player_1', 'l2')).toBeDefined();
        expect(inExile(s, 'player_1', 'mine')).toBeDefined();
        expect(inExile(s, 'player_2', 'theirs')).toBeDefined();
        // STRICT: both stopping nonlands are offered to Etali's controller
        // DURING the resolution (the shared window_cast pick), own and
        // across owners alike — cast free, in any order, or never.
        let pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc?.entityId).toBe('window_cast');
        let r = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { card: 'theirs', targets: ['player_2'] } });
        expect(r.error).toBeUndefined();
        s = r.state;
        pc = (s.fields.pending_choices ?? [])[0]!;
        expect(pc?.entityId).toBe('window_cast');
        r = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { card: 'mine', targets: ['player_2'] } });
        expect(r.error).toBeUndefined();
        s = r.state;
        // Both Shocks were CAST in the window (no mana in pool — free) and
        // resolve off the stack now.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(16); // two free Shocks landed
        // The land beneath the stopping nonland was never castable.
        expect(inExile(s, 'player_2', 'm1')).toBeDefined();
    });

    /** Reach player_1's combat-damage step with `etali` attacking `player_2`
     *  unblocked, then resolve the queued envenom trigger. */
    const etaliHitsUnblocked = (setup: (s: MState) => void = () => {}): MState => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_sickness')], player_2: [] },
        });
        // A hand-built board never ran registerPrintedAbilities, so seed the
        // back face's printed trigger the way entering play would (mirrors the
        // Jitte/other hand-built-trigger tests). A real game gets this from
        // transformTo's registerPrintedAbilities.
        s.effects = [...(s.effects ?? []),
            { instanceId: 'etali_envenom', sourceInstanceId: 'etali', sourceTemplateId: 'etali_primal_sickness', kind: 'trigger', key: 'envenom', order: 0 }];
        setup(s);
        s = declareAttackers(s, 'player_1', ['etali']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state;      // unblocked
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_damage: 11 to the face, envenom queued
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // envenom resolves
        return s;
    };

    it('back-face combat damage gives that many poison counters (scales to the 11 damage dealt)', () => {
        const s = etaliHitsUnblocked();
        expect(s.counters.health.player_2).toBe(9);   // 20 − 11 combat damage (still real life loss)
        expect(s.counters.poison.player_2).toBe(11);  // …and 11 poison — the amount, not a flat 1
        expect(s.counters.game_over).toBe(true);      // ten+ poison loses (CR 704.5c)
        expect(s.counters.winner).toBe('player_1');
    });

    it('BATCHED: the poison gift ADDS to existing counters (relative write, not an absolute set)', () => {
        // Legend rule forbids two same-named Etalis in one combat, so the
        // simultaneity property under test is the counter WRITE being additive:
        // pre-load poison and confirm the 11 accumulates onto it (4 + 11 = 15).
        const s = etaliHitsUnblocked(st => { st.counters.poison = { player_1: 0, player_2: 4 }; });
        expect(s.counters.poison.player_2).toBe(15);
    });
});
