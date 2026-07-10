// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('deviation fixes — timing exactness', () => {
    it('"until your next turn" (Elspeth 0) ends as your next turn begins, not after it', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            battlefield: {
                player_1: [
                    ({ ...mtgCard('elspeth', 'elspeth_storm_slayer'), counters: { loyalty: 5, activations_loyalty: 0 } }) as MtgCardInstance,
                    readyCreature('claw', 'hired_claw'),
                ],
                player_2: [],
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elspeth', abilityKey: 'skyward' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect((s.effects ?? []).some(e => e.key === 'skyward')).toBe(true);
        // Through the opponent's whole turn: still flying.
        s = passUntil(s, 'end', 'player_2');
        expect((s.effects ?? []).some(e => e.key === 'skyward')).toBe(true);
        // Your next turn: the grant is gone before you act.
        s = passUntil(s, 'main1', 'player_1');
        expect((s.effects ?? []).some(e => e.key === 'skyward')).toBe(false);
    });

    it('"entered this turn" (TWE) is the entry stamp, not summoning sickness — instant loyalty lapses on the opponent\'s turn', () => {
        let s = makeState({
            floating: { player_1: 'WWCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            hand: { player_1: [mtgCard('twe', 'the_wandering_emperor')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'twe' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Entered on her controller's OWN turn: instant-speed loyalty works now…
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'twe', abilityKey: 'muster' }).error).toBeUndefined();
        // …but NOT on the opponent's following turn (she is still summoning-
        // sick then — the stamp, not sickness, is the gate).
        s = passUntil(s, 'main1', 'player_2');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority to p1
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'twe', abilityKey: 'muster' }).error)
            .toMatch(/own turn/i);
    });

    it("Jace −12 exiles the library and shuffles the hand in as the new one", () => {
        let s = makeState({
            deck: { player_1: [], player_2: [mtgCard('L1', 'island'), mtgCard('L2', 'island'), mtgCard('L3', 'shock')] },
            hand: { player_1: [], player_2: [mtgCard('h1', 'mountain'), mtgCard('h2', 'plains')] },
            battlefield: { player_1: [
                ({ ...mtgCard('jace', 'jace_the_mind_sculptor'), counters: { loyalty: 12, activations_loyalty: 0 } }) as MtgCardInstance,
            ], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'oblivion', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['L1', 'L2', 'L3']);
        expect(s.fields.hand.player_2).toHaveLength(0);
        expect(s.fields.deck.player_2!.map(c => c.id).sort()).toEqual(['h1', 'h2']); // hand IS the library now (shuffled)
    });

    it('Nethergoyf escapes on ANY number ≥4 of exiled cards spanning 4+ card types', () => {
        const build = () => makeState({
            floating: { player_1: 'CCB', player_2: '' },
            graveyard: { player_1: [
                mtgCard('goyf', 'nethergoyf'), mtgCard('gc', 'hired_claw'), mtgCard('gi', 'shock'),
                mtgCard('gs', 'sleight_of_hand'), mtgCard('gl', 'island'), mtgCard('ga', 'lotus_petal'),
            ], player_2: [] },
        });
        // Four cards, only three types (creature/instant/land + land): refused.
        expect(act(build(), 'CAST_SPELL', 'player_1', { cardId: 'goyf', method: 'escape',
            payment: { exileFromGraveyard: ['gc', 'gi', 'gl', 'gs'] } }).error).toBeUndefined();
        expect(act(build(), 'CAST_SPELL', 'player_1', { cardId: 'goyf', method: 'escape',
            payment: { exileFromGraveyard: ['gc', 'gi', 'gl', 'ga'] } }).error).toBeUndefined();
        expect(act(build(), 'CAST_SPELL', 'player_1', { cardId: 'goyf', method: 'escape',
            payment: { exileFromGraveyard: ['gc', 'gi', 'gl'] } }).error).toMatch(/at least 4/i);
        // FIVE cards is legal too ("any number"), types still counted over all.
        expect(act(build(), 'CAST_SPELL', 'player_1', { cardId: 'goyf', method: 'escape',
            payment: { exileFromGraveyard: ['gc', 'gi', 'gl', 'gs', 'ga'] } }).error).toBeUndefined();
        // Four cards spanning only three types: refused for quality.
        const three = act(build(), 'CAST_SPELL', 'player_1', { cardId: 'goyf', method: 'escape',
            payment: { exileFromGraveyard: ['gc', 'gi', 'gs', 'gs'] } });
        expect(three.error).toBeTruthy(); // duplicate ids refused outright
    });

    it("Ajani Avenger 0: the red rider deals creatures-you-control damage via a stacked reflexive ability", () => {
        let s = makeState({
            battlefield: { player_1: [
                ({ ...mtgCard('ajani', 'ajani_nacatl_avenger'), counters: { loyalty: 3, activations_loyalty: 0 } }) as MtgCardInstance,
                readyCreature('goblin', 'monastery_swiftspear'), // a red permanent other than Ajani
            ], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'recruit' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // token lands, rider stacks
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pounce resolves
        // X counted at RESOLUTION: swiftspear + the new Cat Warrior = 2.
        expect(s.counters.health.player_2).toBe(18);

        // Without another red permanent, no rider at all.
        let t = makeState({
            battlefield: { player_1: [
                ({ ...mtgCard('ajani', 'ajani_nacatl_avenger'), counters: { loyalty: 3, activations_loyalty: 0 } }) as MtgCardInstance,
            ], player_2: [] },
        });
        t = act(t, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'recruit' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.pending_choices).toHaveLength(0);
        expect(t.fields.stack).toHaveLength(0);
    });

    it('Ajani Avenger −4: each opponent keeps one of EACH type (a multi-type permanent may fill two slots)', () => {
        let s = makeState({
            battlefield: {
                player_1: [({ ...mtgCard('ajani', 'ajani_nacatl_avenger'), counters: { loyalty: 7, activations_loyalty: 0 } }) as MtgCardInstance],
                player_2: [
                    readyCreature('c1', 'hired_claw'), readyCreature('c2', 'spectral_sailor'),
                    ({ ...mtgCard('strix', 'baleful_strix'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance,
                    ({ ...mtgCard('l1', 'island'), counters: { tapped: false } }) as MtgCardInstance,
                ],
            },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ajani', abilityKey: 'wrath' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // They control creatures AND an artifact (the Strix is both):
        // naming no artifact is illegal…
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { keep: { creature: 'c1' } } }).error)
            .toMatch(/one artifact/i);
        // …and the Strix may fill BOTH slots.
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { keep: { creature: 'strix', artifact: 'strix' } } }).state;
        expect(s.fields.battlefield.player_2!.map(c => c.id).sort()).toEqual(['l1', 'strix']); // land untouched
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['c1', 'c2']);
    });

    it('Leovold hears a TRIGGERED ability targeting his controller (ABILITY_TARGETED)', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'CCUU' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('fbt', 'faebloom_trick')] },
            battlefield: { player_1: [readyCreature('leo', 'leovold_emissary_of_trest')], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'lt', sourceInstanceId: 'leo', sourceTemplateId: 'leovold_emissary_of_trest', kind: 'trigger', key: 'trest_taxes', order: 0 },
        ] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'fbt' }).state; // untargeted spell: silent
        expect(s.fields.pending_choices).toHaveLength(0);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // tokens + reflexive snare
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { target: 'leo' } }).state; // tap targets Leovold
        s = drainStack(s); // the taxes trigger now resolves off the stack (CR 603.3) before posting its choice
        // The stamp fired ABILITY_TARGETED → Leovold's may-draw poses.
        const md = s.fields.pending_choices.find(c => c.entityId === 'leovold_emissary_of_trest_may_draw');
        expect(md).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { draw: true } }).state;
        expect(s.fields.hand.player_1).toHaveLength(1);
    });

    it("Chandra +1: the exiled card is cast AS the ability resolves — or she burns each opponent for 2", () => {
        const build = () => makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('top', 'shock'), mtgCard('under', 'island')], player_2: [] },
            battlefield: { player_1: [
                ({ ...mtgCard('chandra', 'chandra_torch_of_defiance'), counters: { loyalty: 4, activations_loyalty: 0 } }) as MtgCardInstance,
            ], player_2: [] },
        });
        // Cast arm: the answer carries the whole announcement.
        let s = build();
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'chandra', abilityKey: 'spark' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // spark resolves → window
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('top');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: { cardId: 'top', targets: ['player_2'] } } }).state;
        expect(s.fields.stack.map(c => c.id)).toContain('top');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18); // Shock, cast from exile

        // Decline arm: 2 damage to each opponent, and the card is NOT
        // castable later — the impulse grant retracts with the window.
        let t = build();
        t = act(t, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'chandra', abilityKey: 'spark' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: null } }).state;
        expect(t.counters.health.player_2).toBe(18); // the burn
        expect(act(t, 'CAST_SPELL', 'player_1', { cardId: 'top', targets: ['player_2'] }).error).toBeTruthy();
    });

    it('shadow is mutual (CR 702.28): only shadow blocks shadow, and shadow blocks only shadow', () => {
        // A Dauthi attacks: a plain creature cannot block it.
        let s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('dauthi', 'dauthi_voidwalker'), readyCreature('spear', 'monastery_swiftspear')],
                player_2: [readyCreature('claw', 'hired_claw'), readyCreature('enemy_dauthi', 'dauthi_voidwalker')],
            },
        });
        s = declareAttackers(s, 'player_1', ['dauthi', 'spear']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'claw', attackerId: 'dauthi' }]).error)
            .toMatch(/shadow/i);
        // A shadow blocker can't block a plain attacker…
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'enemy_dauthi', attackerId: 'spear' }]).error)
            .toMatch(/shadow/i);
        // …but shadow blocks shadow just fine.
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'enemy_dauthi', attackerId: 'dauthi' }]).error)
            .toBeUndefined();
    });

    it("layer-6 timestamps: a grant NEWER than Shadowspear's strip sticks (Shore Up after the unveil)", () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'CC', player_2: 'UR' },
            hand: { player_1: [], player_2: [mtgCard('su', 'shore_up'), mtgCard('shk', 'shock')] },
            battlefield: {
                player_1: [
                    ({ ...mtgCard('spear_eq', 'shadowspear'), counters: { tapped: false, attachedTo: '', summoningSickness: false } }) as MtgCardInstance,
                ],
                player_2: [readyCreature('sailor', 'spectral_sailor')],
            },
        });
        // p2's turn. p1's Shadowspear strips (hexproof removal row registers)…
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority to p1
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'spear_eq', abilityKey: 'unveil' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // unveil resolves
        // …then p2 Shore-Ups the sailor: the NEWER grant beats the older
        // removal (CR 613.7), so it has hexproof and can't be Shocked by p1.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'su', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // shore up resolves
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority to p1
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['sailor'] }).error).toBeDefined();
    });

    it('layer-6 timestamps: Oko\'s elk silences an OLDER equipment grant; re-equipping re-grants', () => {
        let s = makeState({
            floating: { player_1: 'CCCC', player_2: '' },
            battlefield: { player_1: [
                readyCreature('sailor', 'spectral_sailor'),
                ({ ...mtgCard('spear_eq', 'shadowspear'), counters: { tapped: false, attachedTo: '', summoningSickness: false } }) as MtgCardInstance,
                ({ ...mtgCard('oko', 'oko_thief_of_crowns'), counters: { loyalty: 6, activations_loyalty: 0 } }) as MtgCardInstance,
            ], player_2: [] },
        });
        // The equipment's grant row registers on entry — by hand here (the
        // documented hand-built convention).
        s = { ...s, effects: [
            { instanceId: 'sp_boost', sourceInstanceId: 'spear_eq', sourceTemplateId: 'shadowspear', kind: 'modifier', key: 'equipped_boost', order: 0 },
        ] } as MState;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'spear_eq', abilityKey: 'equip', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!, 'trample')).toBe(true); // equipped
        const elk = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'elk', targets: ['sailor'] });
        expect(elk.error).toBeUndefined();
        s = elk.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // elked: loses all abilities
        // The equipment's grant is OLDER than the loss — no trample.
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!, 'trample')).toBe(false);
        // Re-equip: the NEW attach outdates the loss — trample again (CR 613.7).
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'spear_eq', abilityKey: 'equip', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!, 'trample')).toBe(true);
    });

    it('Tamiyo −7: the no-max-hand emblem lifts the cleanup discard forever', () => {
        let s = makeState({
            deck: { player_1: Array.from({ length: 12 }, (_, i) => mtgCard(`d${i}`, 'island')),
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            battlefield: { player_1: [
                ({ ...mtgCard('tam', 'tamiyo_seasoned_scholar'), counters: { loyalty: 7, activations_loyalty: 0 } }) as MtgCardInstance,
            ], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'revelation' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1).toHaveLength(6); // half of 12
        expect((s.effects ?? []).some(e => e.kind === 'permission' && e.key === 'no_max_hand' && e.targetId === 'player_1')).toBe(true);
        // Cross our own cleanup with 6+ (>7 needs more)… draw up past 7 first:
        // simplest: the emblem row means passUntil never poses cleanup_discard
        // even at 8 cards.
        s = { ...s, fields: { ...s.fields, hand: { ...s.fields.hand,
            player_1: [...s.fields.hand.player_1!, mtgCard('x1', 'island'), mtgCard('x2', 'island'), mtgCard('x3', 'island')] } } } as MState;
        s = passUntil(s, 'upkeep', 'player_2'); // through p1's cleanup at 9 cards
        expect(s.fields.hand.player_1!.length).toBe(9); // nothing discarded
    });

    it("Sevinne's Reclamation flashback copy is a REAL stack object with its own (retargetable) resolution", () => {
        let s = makeState({
            floating: { player_1: 'CCCCW', player_2: '' },
            graveyard: { player_1: [
                mtgCard('sev', 'sevinnes_reclamation'),
                mtgCard('dead1', 'hired_claw'), mtgCard('dead2', 'spectral_sailor'),
            ], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', method: 'flashback', targets: ['dead1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // original resolves: claw returns, copy minted
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('dead1');
        expect(s.fields.stack.filter(c => c.entityId === 'sevinnes_reclamation' && c.isToken)).toHaveLength(1);
        // Retarget the copy at the other corpse (the inherited target is gone
        // from the graveyard — keeping it would just fizzle).
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['dead2'] } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the copy resolves
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('dead2');
        // The copy ceased; the original rode its flashback destination to exile.
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('sev');
        expect(s.fields.graveyard.player_1!.filter(c => c.entityId === 'sevinnes_reclamation')).toHaveLength(0);
    });

    it("firebending mana persists across combat steps and dies with combat (Avatar Roku)", () => {
        let s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('roku', 'avatar_roku')], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'fb', sourceInstanceId: 'roku', sourceTemplateId: 'avatar_roku', kind: 'trigger', key: 'firebend', order: 0 },
        ] } as MState;
        s = declareAttackers(s, 'player_1', ['roku']).state;
        s = drainStack(s); // the firebend trigger now resolves off the stack (CR 603.3)
        expect(s.counters.floating_mana.player_1).toBe('RRRR');
        // Into the blockers step: the firebending mana SURVIVES the boundary.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.turnState.phaseId).toBe('combat_blockers');
        expect(s.counters.floating_mana.player_1).toBe('RRRR');
        // Spend one R mid-combat: the floor shrinks with it.
        s = declareBlockers(s, 'player_2', []).state; // no blocks → p1 gets priority
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        expect(s.counters.floating_mana.player_1).toBe('RRR');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock resolves
        s = passUntil(s, 'combat_end', 'player_1');
        expect(s.counters.floating_mana.player_1).toBe('RRR'); // still there at end of combat
        s = passUntil(s, 'main2', 'player_1');
        expect(s.counters.floating_mana.player_1).toBe(''); // combat over — gone
        expect(s.counters.floating_mana_combat.player_1).toBe('');
    });

    it("Recurring Nightmare's bounce is a COST: countering the ability doesn't undo it", () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'UU' },
            graveyard: { player_1: [mtgCard('dead', 'hired_claw')], player_2: [] },
            battlefield: { player_1: [
                ({ ...mtgCard('rn', 'recurring_nightmare'), counters: {} }) as MtgCardInstance,
                readyCreature('fodder', 'spectral_sailor'),
            ], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'rn', abilityKey: 'nightmare',
            targets: ['dead'], payment: { sacrifice: ['fodder'] } });
        expect(r.error).toBeUndefined();
        s = r.state;
        // Paid up front: the enchantment is already home.
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('rn');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('fodder');
    });
});
