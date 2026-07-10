// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 10a — odd subsystems', () => {
    const walker = (id: string, entityId: string, loyalty: number) =>
        ({ ...mtgCard(id, entityId), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;

    it('Time Walk: the caster takes the next turn too, then rotation resumes', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            hand: { player_1: [mtgCard('tw', 'time_walk')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.extra_turns.player_1).toBe(1);
        // Pass the turn: p1 goes AGAIN…
        s = passUntil(s, 'upkeep', 'player_1');
        expect(s.turnState.activePlayerId).toBe('player_1');
        expect(s.counters.extra_turns.player_1).toBe(0); // consumed at untap
        // …and after that one, rotation resumes with p2.
        s = passUntil(s, 'upkeep', 'player_2');
        expect(s.turnState.activePlayerId).toBe('player_2');
    });

    it('revolt (Fatal Push): the 4-mana reach turns on only after a permanent left your battlefield', () => {
        const bear3 = () => ({ ...mtgCard('victim', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
        void bear3;
        // Baseline: a 3-drop is out of range.
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('fp', 'fatal_push')], player_2: [] },
            battlefield: { player_1: [readyCreature('petal', 'lotus_petal')], player_2: [readyCreature('djinn', 'tempest_djinn')] },
        });
        let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fp', targets: ['djinn'] }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'djinn')).toBe(true); // MV 3 > 2, no revolt

        // Crack the Petal first: revolt is on, MV 3 ≤ 4 dies.
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'petal', abilityKey: 'b' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.permanents_left_this_turn.player_1).toBe(1);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fp', targets: ['djinn'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'djinn')).toBe(true);
    });

    it('Titania: ETB raises a land, and her controller\'s lands dying feed 5/3 Elementals', () => {
        let s = makeState({
            floating: { player_1: 'CCCGG', player_2: '' },
            graveyard: { player_1: [mtgCard('gyland', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('titania', 'titania_protector_of_argoth')], player_2: [] },
            battlefield: { player_1: [({ ...mtgCard('bfland', 'island'), counters: { tapped: false } }) as MtgCardInstance], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'titania' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // enters; reclaim poses
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'gyland' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // reclaim resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gyland')).toBe(true);

        // A land of hers hitting the graveyard mints the Elemental
        // (LEFT_BATTLEFIELD → fallen): crack a fetchland.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: [...s.fields.battlefield.player_1!,
                ({ ...mtgCard('fetch', 'flooded_strand'), counters: { tapped: false } }) as MtgCardInstance] } } } as MState;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fetch', abilityKey: 'fetch' }).state;
        // The fallen (LEFT_BATTLEFIELD) trigger now resolves off the stack (CR
        // 603.3); decline the (empty-hit) search if it poses.
        s = drainStack(s, (st, pc) => pc.entityId === 'fetch_land_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).state : null);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'elemental_argoth_token')).toHaveLength(1);
    });

    it('storm (Tendrils): one copy per prior spell this turn, each retargetable', () => {
        let s = makeState({
            floating: { player_1: 'RRCCBB', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock'), mtgCard('tendrils', 'tendrils_of_agony')], player_2: [] },
        });
        // Two spells first (resolve each), then Tendrils: storm 2.
        for (const id of ['s1', 's2']) {
            s = act(s, 'CAST_SPELL', 'player_1', { cardId: id, targets: ['player_2'] }).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        expect(s.counters.health.player_2).toBe(16);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tendrils', targets: ['player_2'] }).state;
        // Original + two copies above it.
        expect(s.fields.stack).toHaveLength(3);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'copy_retarget')).toHaveLength(2);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state;
        for (let i = 0; i < 3; i++) {
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        expect(s.counters.health.player_2).toBe(10); // 16 − 3×2
        expect(s.counters.health.player_1).toBe(26); // +3×2 lifegain
        // Copies ceased; the real card rests in the graveyard once.
        expect(s.fields.graveyard.player_1!.filter(c => c.entityId === 'tendrils_of_agony')).toHaveLength(1);
    });

    it('infect (Blightsteel): players take poison, creatures take -1/-1; ten poison loses', () => {
        let s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'combat_attackers',
            health: { player_1: 20, player_2: 20 },
            battlefield: {
                player_1: [readyCreature('colossus', 'blightsteel_colossus')],
                player_2: [],
            },
        });
        s = declareAttackers(s, 'player_1', ['colossus']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // damage
        expect(s.counters.health.player_2).toBe(20);   // life untouched
        expect(s.counters.poison.player_2).toBe(11);   // 11 poison
        expect(s.counters.game_over).toBe(true);       // ten+ poison loses
        expect(s.counters.winner).toBe('player_1');
    });

    it('Jace, Wielder of Mysteries turns the empty-library draw into a win', () => {
        let s = makeState({
            deck: { player_1: [], player_2: [mtgCard('q1', 'island')] },
            battlefield: { player_1: [walker('jace', 'jace_wielder_of_mysteries', 4)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'erode_mind', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // mills 2 (only 1 there), draws from EMPTY
        expect(s.counters.winner).toBe('player_1');
        expect(s.counters.game_over).toBe(true);
    });

    it('the monarch: crowned on entry, draws at their end step, loses the crown to combat damage', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island'), mtgCard('q3', 'island')] },
            hand: { player_1: [mtgCard('jailer', 'palace_jailer')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('claw', 'hired_claw')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'jailer' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // enters: two ETB triggers → order first
        const order = s.fields.pending_choices.find(c => c.entityId === 'order_triggers')!;
        const groups = JSON.parse(order.counters!.groups as string) as unknown[];
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: groups.map((_, i) => i) } }).state;
        // Both ETB triggers now sit on the stack (CR 603.3); jail is stacked
        // ABOVE coronation, so it resolves first and halts on its own target
        // pick — answer that inline so coronation (below it) can resolve too.
        s = drainStack(s, (st, pc) => pc.entityId === 'palace_jailer_pick_prisoner'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'claw' } }).state : null);
        expect(s.counters.monarch).toBe('player_1');
        expect(s.fields.exile.player_2!.some(c => c.id === 'claw')).toBe(true);

        // The monarch draws at their own end step.
        const handBefore = s.fields.hand.player_1!.length;
        s = passUntil(s, 'end', 'player_1');
        s = passUntil(s, 'upkeep', 'player_2');
        expect(s.fields.hand.player_1!.length).toBeGreaterThan(handBefore);

        // p2's unblocked attacker steals the crown — and frees the prisoner.
        s = passUntil(s, 'combat_attackers', 'player_2');
        // p2 has no creature (claw jailed) — give them one? The claw returns
        // on crown steal, so steal with a fresh attacker instead:
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_2: [...s.fields.battlefield.player_2!, readyCreature('runner', 'monastery_swiftspear')] } } } as MState;
        s = declareAttackers(s, 'player_2', ['runner']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // → blockers
        s = declareBlockers(s, 'player_1', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // damage: crown stolen
        s = drainStack(s); // the crown_steal trigger now resolves off the stack (CR 603.3)
        expect(s.counters.monarch).toBe('player_2');
        // "…until an OPPONENT becomes the monarch": the prisoner walks free.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'claw')).toBe(true);
    });


});
