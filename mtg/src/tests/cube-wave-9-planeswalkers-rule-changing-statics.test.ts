// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 9 — planeswalkers & rule-changing statics', () => {
    /** A hand-built battlefield planeswalker (printed loyalty, latch clear). */
    const walker = (id: string, entityId: string, loyalty: number) =>
        ({ ...mtgCard(id, entityId), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
    /** The documented hand-built-permanent convention: rows by hand. */
    const row = (kind: 'trigger' | 'modifier' | 'replacement', key: string, sourceId: string, templateId: string, targetId?: string) =>
        ({ instanceId: `${key}_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: templateId,
           kind, key, order: 0, ...(targetId !== undefined ? { targetId } : {}) });

    it("hullbreach: each replaced draw of a chain mints a Treasure — Brainstorm into Hullbreacher is three Treasures, zero cards", () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'U' },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')] },
            hand: { player_1: [], player_2: [mtgCard('bs', 'brainstorm'), mtgCard('sp1', 'island'), mtgCard('sp2', 'island')] },
            battlefield: { player_1: [readyCreature('breacher', 'hullbreacher')], player_2: [] },
        });
        s = { ...s, effects: [row('replacement', 'hullbreach', 'breacher', 'hullbreacher')] } as MState;

        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bs' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        // All three draws replaced (main phase — the draw-step exemption is off).
        expect(s.fields.deck.player_2).toHaveLength(3);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'treasure_token')).toHaveLength(3);
        // Brainstorm's put-back still wants two cards — the spares go.
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { back: ['sp1', 'sp2'] } }).state;
        expect(s.fields.deck.player_2).toHaveLength(5);
        expect(s.fields.hand.player_2).toHaveLength(0);
    });

    it('Teferi +1: your sorceries gain flash until your next turn', () => {
        let s = makeState({
            floating: { player_1: 'RUU', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock'), mtgCard('sleight', 'sleight_of_hand')], player_2: [] },
            battlefield: { player_1: [walker('teferi', 'teferi_time_raveler', 4)], player_2: [] },
        });
        // Baseline: a sorcery under an occupied stack is refused.
        let base = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        expect(act(base, 'CAST_SPELL', 'player_1', { cardId: 'sleight' }).error).toBeTruthy();

        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'teferi', abilityKey: 'hasten' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'teferi')!.counters!.loyalty).toBe(5);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // permission row lands
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        const flashed = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sleight' });
        expect(flashed.error).toBeUndefined(); // sorcery mid-stack, flashed
        expect(flashed.state.fields.stack).toHaveLength(2);
    });

    it('The Wandering Emperor: flashes in, and while fresh her loyalty works at instant speed', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'WWCC', player_2: 'R' },
            hand: { player_1: [mtgCard('twe', 'the_wandering_emperor')], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [], player_2: [
                { ...mtgCard('claw', 'hired_claw'), counters: { tapped: true, summoningSickness: false, damage: 0 } } as MtgCardInstance,
            ] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const flash = act(s, 'CAST_SPELL', 'player_1', { cardId: 'twe' });
        expect(flash.error).toBeUndefined(); // flash, mid-stack, on the opponent's turn
        s = flash.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // TWE resolves (LIFO)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // Shock resolves
        expect(s.counters.health.player_1).toBe(18);
        const twe = s.fields.battlefield.player_1!.find(c => c.id === 'twe')!;
        expect(twe.counters!.loyalty).toBe(3);

        // Instant-speed −2 on the opponent's turn: exile the tapped attacker.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority to p1
        const condemn = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'twe', abilityKey: 'condemn', targets: ['claw'] });
        expect(condemn.error).toBeUndefined();
        s = condemn.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('claw');
        expect(s.counters.health.player_1).toBe(20); // 18 + 2
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'twe')!.counters!.loyalty).toBe(1);
        // The shared once-per-turn loyalty latch still applies.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority back to p1
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'twe', abilityKey: 'muster' }).error)
            .toMatch(/already activated a loyalty ability/i);
    });

    it("Chandra −7: the emblem sears 5 off every spell its owner casts", () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [walker('chandra', 'chandra_torch_of_defiance', 7)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'chandra', abilityKey: 'ignite' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.command.player_1!.some(c => c.entityId === 'chandra_emblem')).toBe(true);

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        const aim = s.fields.pending_choices.find(c => c.entityId === 'chandra_emblem_aim');
        expect(aim).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        // The emblem's blaze is a stacked ability ABOVE the spell (LIFO).
        expect(s.fields.stack.map(c => c.entityId)).toEqual(['shock', 'chandra_emblem_blaze']);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(15); // the emblem's 5 first
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(13); // + Shock's 2
    });

    it('Wrenn −7: the retrace emblem is a permanent player-anchored permission — Shock retraces from the yard by pitching a land', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [walker('wrenn', 'wrenn_and_six', 7)], player_2: [] },
        });
        // No emblem yet: the graveyard is closed.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', method: 'retrace', targets: ['player_2'],
            payment: { discard: ['isl'] } }).error).toMatch(/cannot be cast from your graveyard/i);

        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wrenn', abilityKey: 'seasons' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect((s.effects ?? []).some(e => e.kind === 'permission' && e.key === 'retrace' && e.targetId === 'player_1')).toBe(true);
        // Paying the whole 7 emptied her loyalty — 704.5i already took her,
        // but the emblem is PLAYER-anchored and survives its dead source.
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('wrenn');

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', method: 'retrace', targets: ['player_2'],
            payment: { discard: ['isl'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('isl'); // the land, discarded
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('shk'); // back in the yard, retrace again someday
    });

    it('Ajani, Nacatl Pariah flips when another Cat dies — and TWO cats dying in one combat batch pose the flip exactly once', () => {
        // p2's two claws attack; p1 blocks each with a Cat Warrior. All four die
        // in ONE damage batch → vengeance is coalesceBatch, so "one or more other
        // Cats die" fires ONCE: a single avenge choice, no ordering prompt.
        let s = makeState({
            activePlayerId: 'player_2',
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('ajani', 'ajani_nacatl_pariah'),
                           readyCreature('cat1', 'cat_warrior_token'), readyCreature('cat2', 'cat_warrior_token')],
                player_2: [readyCreature('a1', 'hired_claw'), readyCreature('a2', 'hired_claw')],
            },
        });
        s = { ...s, effects: [
            row('trigger', 'first_friend', 'ajani', 'ajani_nacatl_pariah'),
            row('trigger', 'vengeance', 'ajani', 'ajani_nacatl_pariah'),
        ] } as MState;
        s = declareAttackers(s, 'player_2', ['a1', 'a2']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = declareBlockers(s, 'player_1', [
            { blockerId: 'cat1', attackerId: 'a1' }, { blockerId: 'cat2', attackerId: 'a2' },
        ]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // active player (attacker) gets priority first (CR 509.4a)
        const combat = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // damage batch
        expect(combat.error).toBeUndefined();
        s = combat.state;
        // One coalesced firing → no ordering prompt, exactly one avenge choice.
        expect(s.fields.pending_choices.some(c => c.entityId === 'order_triggers')).toBe(false);
        s = drainStack(s); // the vengeance trigger now resolves off the stack (CR 603.3) before posting the avenge choice
        const avenge = s.fields.pending_choices.filter(c => c.entityId === 'ajani_nacatl_pariah_avenge');
        expect(avenge).toHaveLength(1);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { transform: true } }).state;
        const avenger = s.fields.battlefield.player_1!.find(c => c.entityId === 'ajani_nacatl_avenger')!;
        expect(avenger).toBeDefined();
        expect(avenger.counters!.loyalty).toBe(3);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'ajani_nacatl_pariah_avenge')).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'ajani_nacatl_avenger')).toHaveLength(1);
    });

    it('Minsc & Boo: Boo on entry, Boo again each upkeep (the legend rule keeps one), and −2 throws him for power + Hamster draws', () => {
        let s = makeState({
            floating: { player_1: 'CCRG', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            hand: { player_1: [mtgCard('minsc', 'minsc_and_boo')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'minsc' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3) before posting the create choice
        // "You MAY create Boo" — a decline-able choice.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { create: true } }).state;
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'boo_token')).toHaveLength(1);

        // Round-trip to p1's upkeep: Boo again (accepted); legendary — the
        // CONTROLLER now picks which Boo lives.
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        s = drainStack(s); // the upkeep trigger now resolves off the stack (CR 603.3) before posting the create choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { create: true } }).state;
        const boos = s.fields.battlefield.player_1!.filter(c => c.entityId === 'boo_token');
        expect(boos).toHaveLength(2); // both alive until the legend choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { keep: boos[0]!.id } }).state;
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'boo_token')).toHaveLength(1);

        s = passUntil(s, 'main1', 'player_1');
        const boo = s.fields.battlefield.player_1!.find(c => c.entityId === 'boo_token')!;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'minsc', abilityKey: 'favored_snack' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const handBefore = s.fields.hand.player_1!.length;
        const healthBefore = s.counters.health.player_2!;
        // Two-step reflexive: sacrifice, then aim the stacked damage.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { sacrifice: boo.id } }).state;
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'boo_token')).toHaveLength(0);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // hurl resolves
        expect(s.counters.health.player_2).toBe(healthBefore - 1);          // Boo's power
        expect(s.fields.hand.player_1!.length).toBe(handBefore + 1);        // Hamster: draw X
    });

    it('She-Hulk returns damage dealt to a creature you control — once per turn', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('shk1', 'shock'), mtgCard('shk2', 'shock')] },
            battlefield: { player_1: [readyCreature('hulk', 'sensational_she_hulk')], player_2: [] },
        });
        s = { ...s, effects: [row('trigger', 'gamma_smash', 'hulk', 'sensational_she_hulk')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk1', targets: ['hulk'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // 2 damage to the 6/6
        const smash = s.fields.pending_choices.find(c => c.entityId === 'sensational_she_hulk_smash');
        expect(smash).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        expect(s.counters.health.player_2).toBe(20); // targeted, but the ability is ON THE STACK
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.counters.health.player_2).toBe(18); // that much damage, returned

        // Only once each turn: a second hit poses no choice.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk2', targets: ['hulk'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.counters.health.player_2).toBe(18);
    });

    it('She-Hulk "any target" (CR 115.4): a land is rejected; a creature/player is accepted', () => {
        // The bug: `fieldName === 'battlefield'` wrongly accepted ANY permanent.
        // A land is a battlefield permanent but NOT a legal "any target".
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
            battlefield: {
                player_1: [readyCreature('hulk', 'sensational_she_hulk')],
                player_2: [mtgCard('land', 'island')], // a plain land permanent
            },
        });
        s = { ...s, effects: [row('trigger', 'gamma_smash', 'hulk', 'sensational_she_hulk')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['hulk'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // 2 damage to the 6/6 → smash choice
        expect(s.fields.pending_choices.find(c => c.entityId === 'sensational_she_hulk_smash')).toBeDefined();
        // A land: NOT a creature/planeswalker/player → rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'land' } }).error)
            .toMatch(/not a legal target/);
        // A creature (She-Hulk) and a player are both legal.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'hulk' } }).error).toBeUndefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_1' } }).error).toBeUndefined();
    });

    it('Narset −2: dig four, take a noncreature-nonland, bottom the rest', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('c1', 'hired_claw'), mtgCard('s1', 'shock'),
                               mtgCard('l1', 'island'), mtgCard('s2', 'sleight_of_hand'), mtgCard('deep', 'island')], player_2: [] },
            battlefield: { player_1: [walker('narset', 'narset_parter_of_veils', 5)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'narset', abilityKey: 'part_veils' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // A creature or land is refused; Shock is taken.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'c1' } }).error).toMatch(/creature or land/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'l1' } }).error).toMatch(/creature or land/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 's1' } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['s1']);
        // The other three went to the bottom IN A RANDOM (seeded) ORDER;
        // the fifth card now sits on top, untouched by the subset shuffle.
        const deck = s.fields.deck.player_1!.map(c => c.id);
        expect(deck[0]).toBe('deep');
        expect(deck.slice(1).sort()).toEqual(['c1', 'l1', 's2']);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'narset')!.counters!.loyalty).toBe(3);

        // Determinism: the same seed reproduces the same bottom order; the
        // permutation is the seeded draw, not the reveal order.
        let t = makeState({
            deck: { player_1: [mtgCard('c1', 'hired_claw'), mtgCard('s1', 'shock'),
                               mtgCard('l1', 'island'), mtgCard('s2', 'sleight_of_hand'), mtgCard('deep', 'island')], player_2: [] },
            battlefield: { player_1: [walker('narset', 'narset_parter_of_veils', 5)], player_2: [] },
        });
        t = act(t, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'narset', abilityKey: 'part_veils' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 's1' } }).state;
        expect(t.fields.deck.player_1!.map(c => c.id)).toEqual(deck);
    });
});
