// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 10b — ward, the upkeep batch, division, exhaust', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('ward: targeting the booted creature ransoms the spell — decline counters it, paying resolves it', () => {
        const build = () => {
            let s = makeState({
                activePlayerId: 'player_2',
                floating: { player_1: 'C', player_2: 'RR' },
                hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
                battlefield: { player_1: [
                    readyCreature('sailor', 'spectral_sailor'),
                    onField('boots', 'lavaspur_boots', { tapped: false, attachedTo: 'sailor', attachedSeq: 1 }),
                ], player_2: [] },
            });
            return { ...s, effects: [
                { instanceId: 'bb', sourceInstanceId: 'boots', sourceTemplateId: 'lavaspur_boots', kind: 'modifier', key: 'equipped_boost', order: 0 },
            ] } as MState;
        };
        // Decline: the shock is countered on the spot.
        let s = build();
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['sailor'] }).state;
        const ransom = s.fields.pending_choices.find(c => c.entityId === 'ward_ransom');
        expect(ransom).toBeDefined();
        expect(ransom!.counters!.chooser).toBe('player_2');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'shk')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sailor')).toBe(true);

        // Pay {1}: the spell survives and kills through the ward.
        let t = build();
        t = act(t, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['sailor'] }).state;
        t = act(t, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } }).state;
        expect(t.counters.floating_mana.player_2).toBe(''); // RR: Shock's R + ward {1}
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(t.fields.battlefield.player_1!.some(c => c.id === 'sailor')).toBe(false);
    });

    it('The One Ring: cast grants protection-from-everything until your next turn; burden draws grow and bite', () => {
        let s = makeState({
            floating: { player_1: 'CCCC', player_2: 'R' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            hand: { player_1: [mtgCard('ring', 'the_one_ring')], player_2: [mtgCard('shk', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ring' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the ETB protection trigger now resolves off the stack (CR 603.3)
        expect((s.effects ?? []).some(e => e.key === 'protection_everything' && e.targetId === 'player_1')).toBe(true);
        // Sheltered: the opponent cannot even target you.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['player_1'] }).error)
            .toMatch(/protection from everything/i);
        // Burden: tap to draw 1 (one burden), upkeep bites for 1.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ring', abilityKey: 'delve_deep' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!).toHaveLength(1);
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1'); // upkeep bit for the burden
        expect(s.counters.health.player_1).toBe(19);
        // The shelter lapsed by your next turn.
        expect((s.effects ?? []).some(e => e.key === 'protection_everything')).toBe(false);
    });

    it('Memory Jar: seven fresh cards, then hands discard and the exiled cards come home at end step', () => {
        let s = makeState({
            deck: { player_1: Array.from({ length: 8 }, (_, i) => mtgCard(`d${i}`, 'island')),
                    player_2: Array.from({ length: 8 }, (_, i) => mtgCard(`q${i}`, 'island')) },
            hand: { player_1: [mtgCard('keep1', 'shock')], player_2: [mtgCard('keep2', 'island')] },
            battlefield: { player_1: [onField('jar', 'memory_jar', { tapped: false })], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jar', abilityKey: 'shatter_memory' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!).toHaveLength(7);
        expect(s.fields.hand.player_2!).toHaveLength(7);
        expect(s.fields.exile.player_1!.some(c => c.id === 'keep1')).toBe(true);
        // Face down: each player's exiled hand is visible only to its owner.
        expect(s.fields.exile.player_1!.find(c => c.id === 'keep1')!.visibility).toEqual(['player_1']);
        const oppView = playerView(mtgDsl, s, 'player_2');
        expect(oppView.fields.exile.player_1!.some(c => c.id === 'keep1')).toBe(false);   // hidden from opponent
        expect(oppView.fields.exile.player_1!.every(c => (c as unknown as { hidden?: boolean }).hidden)).toBe(true);
        expect(playerView(mtgDsl, s, 'player_1').fields.exile.player_1!.some(c => c.id === 'keep1')).toBe(true); // owner sees it
        // END_STEP_BEGAN fires the return: hands discard, exiles come home.
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s); // the end-step return trigger now resolves off the stack (CR 603.3)
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['keep1']);
        expect(s.fields.hand.player_2!.map(c => c.id)).toEqual(['keep2']);
    });

    it('division: Pyrokinesis splits 4 at announcement; Fury divides via its reflexive trigger', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'CCCCRR' },
            hand: { player_1: [], player_2: [mtgCard('pyro', 'pyrokinesis')] },
            battlefield: { player_1: [readyCreature('a', 'elvish_mystic'), readyCreature('b', 'tempest_djinn')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'pyro', targets: ['a', 'b'], division: { a: 1, b: 2 } }).error)
            .toMatch(/sum to 4/i);
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'pyro', targets: ['a', 'b'], division: { a: 1, b: 3 } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['a']); // 1 kills the 1/1
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'b')!.counters!.damage).toBe(3); // 0/4 survives at 3

        // Fury: pitch-cast via evoke, then the ETB division.
        let f = makeState({
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('fury', 'fury'), mtgCard('pitch', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('x', 'hired_claw'), readyCreature('y', 'monastery_swiftspear')] },
        });
        f = act(f, 'CAST_SPELL', 'player_1', { cardId: 'fury', method: 'evoke', payment: { exileFromHand: ['pitch'] } }).state;
        f = act(f, 'EXCHANGE_PRIORITY', 'player_1').state;
        f = act(f, 'EXCHANGE_PRIORITY', 'player_2').state; // enters: two ETB triggers → order first
        const ord = f.fields.pending_choices.find(c => c.entityId === 'order_triggers')!;
        const grp = JSON.parse(ord.counters!.groups as string) as unknown[];
        f = act(f, 'SUBMIT_CHOICE', 'player_1', { answer: { order: grp.map((_, i) => i) } }).state;
        f = drainStack(f); // both ETB triggers now resolve off the stack (CR 603.3); this one halts on its own choice
        const divide = f.fields.pending_choices.find(c => c.entityId === 'fury_divide');
        expect(divide).toBeDefined();
        // Seat-contract regression (seat-fuzzer game=mtg seed mtg-s2-m0): the
        // `{division: {targetId: amount}}` answer shape is one the generic soup
        // never brews, so before the authored enumerateAnswers the dividing seat
        // was offered ZERO legal SUBMIT_CHOICE answers and hard-stalled. Assert the
        // enumeration now surfaces ≥1 offer that dispatches cleanly.
        const furyOffers = availableActions(mtgDsl, f, 'player_1').filter(a => a.type === 'SUBMIT_CHOICE');
        expect(furyOffers.length).toBeGreaterThan(0); // pre-fix: ZERO
        let furyBound = 0;
        for (const a of furyOffers) {
            expect(furyBound++).toBeLessThan(30);
            const div = (a.payload!.answer as { division: Record<string, number> }).division;
            expect(Object.values(div).reduce((x, y) => x + y, 0)).toBe(4); // sums to 4
            expect(dispatch(mtgDsl, f, a).error).toBeUndefined();           // dispatches cleanly
        }
        f = act(f, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { x: 2, y: 2 } } }).state;
        f = drainStack(f); // the divided-damage ability and any remaining trigger resolve off the stack (CR 603.3)
        expect(f.fields.battlefield.player_2 ?? []).toHaveLength(0); // both die
    });

    it('exhaust (Loot): once EVER — the latch survives untap steps', () => {
        let s = makeState({
            floating: { player_1: 'UUG', player_2: '' },
            deck: { player_1: Array.from({ length: 8 }, (_, i) => mtgCard(`d${i}`, 'island')),
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            battlefield: { player_1: [readyCreature('loot', 'loot_the_pathfinder'),
                ({ ...mtgCard('f1', 'forest'), counters: { tapped: false } }) as MtgCardInstance], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'loot', abilityKey: 'insight' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!).toHaveLength(3);
        // Next turn, untapped again — but exhaust never resets.
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'loot', abilityKey: 'insight' }).error)
            .toMatch(/exhaust/i);
        // A DIFFERENT exhaust ability still works (each once) — surge is a
        // real MANA ability now (ACTIVATE_MANA_ABILITY, no stack), latched as a group.
        const surge = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'loot', abilityKey: 'surge_r' });
        expect(surge.error).toBeUndefined();
        expect(surge.state.counters.floating_mana.player_1).toBe('RRR');
        // The group latch survives untaps: any surge color is spent forever.
        let u = passUntil(surge.state, 'upkeep', 'player_2');
        u = passUntil(u, 'main1', 'player_1');
        expect(act(u, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'loot', abilityKey: 'surge_g' }).error)
            .toMatch(/exhaust/i);
    });

    it('improvise (Kappa Cannoneer): artifacts tap to pay generic; ward {4} ransoms opposing removal', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: 'RCCCC' },
            hand: { player_1: [mtgCard('kappa', 'kappa_cannoneer')], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [
                onField('a1', 'lotus_petal', { tapped: false }),
                onField('a2', 'mishras_bauble', { tapped: false }),
                onField('a3', 'memory_jar', { tapped: false }),
                onField('a4', 'mana_crypt', { tapped: false }),
                onField('a5', 'the_one_ring', { tapped: false }),
            ], player_2: [] },
        });
        // {5}{U} with only U floating: improvise taps five artifacts.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'kappa', payment: { tapArtifacts: ['a1', 'a2', 'a3', 'a4', 'a5'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.battlefield.player_1!.filter(c => c.counters?.tapped === true)).toHaveLength(5);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // enters (+1/+1 from its own artifact ETB)
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3)
        const kappa = s.fields.battlefield.player_1!.find(c => c.id === 'kappa')!;
        expect(kappa.counters!.plus1).toBe(1);
        // Ward {4}: the opponent's Shock is ransomed.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['kappa'] }).state;
        const ransom = s.fields.pending_choices.find(c => c.entityId === 'ward_ransom')!;
        expect(ransom.counters!.amount).toBe(4);
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } }).state;
        expect(s.counters.floating_mana.player_2).toBe(''); // R paid Shock, CCCC the ward
    });

    it('Ephemerate: flickers now, rebounds from exile at your next upkeep for free', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            hand: { player_1: [mtgCard('eph', 'ephemerate')], player_2: [] },
            battlefield: { player_1: [readyCreature('sailor', 'spectral_sailor'), readyCreature('sailor2', 'monastery_swiftspear')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eph', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Flickered: back on the battlefield as a NEW object (sick again).
        const sailor = s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!;
        expect(sailor.counters!.summoningSickness).toBe(true);
        // The spell rebounded to exile, not the graveyard.
        expect(s.fields.exile.player_1!.some(c => c.id === 'eph')).toBe(true);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        // Next upkeep: the free recast window.
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        s = drainStack(s); // the rebound trigger now resolves off the stack (CR 603.3) before posting its choice
        const window = s.fields.pending_choices.find(c => c.entityId === 'ephemerate_rebound_window');
        expect(window).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: { cardId: 'eph', method: 'granted', targets: ['sailor2'] } } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sailor2')!.counters!.summoningSickness).toBe(true); // reflickered
        // Second time around it rests in the graveyard (not cast from hand).
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'eph')).toBe(true);
    });
});
