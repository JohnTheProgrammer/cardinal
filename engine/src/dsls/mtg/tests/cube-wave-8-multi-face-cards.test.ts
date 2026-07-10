// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 8 — multi-face cards', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('adventure: Stomp exiles the Giant with a standing return ticket at printed cost', () => {
        let s = makeState({
            floating: { player_1: 'CCRRRR', player_2: '' },
            hand: { player_1: [mtgCard('bone', 'bonecrusher_giant')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bone', method: 'adventure', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18); // Stomp hit
        expect(s.counters.damage_prevention_off_turn).toBe(s.turnState.turnNumber); // "damage can't be prevented this turn"
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('bone'); // on an adventure
        // The Stomp face is not re-castable; the creature face is, at {2}{R}.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bone', method: 'adventure' }).error)
            .toContain('printed cost');
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bone' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('bone');
    });

    it('MDFC: Sink into Stupor plays as Soporific Springs off the back face', () => {
        let s = makeState({ hand: { player_1: [mtgCard('sink', 'sink_into_stupor')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sink', face: 'back' }).state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sink')!;
        expect(land.entityId).toBe('soporific_springs'); // transformed to the land face
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3) before posting its choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(17); // pay 3, not 2
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sink')!.counters?.tapped).toBe(false);
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sink' }).state;
        expect(s.counters.floating_mana.player_1).toBe('U');
    });

    it('Fable of the Mirror-Breaker rides its three chapters into Reflection of Kiki-Jiki', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' },
            deck: { player_1: Array.from({ length: 8 }, (_, i) => mtgCard(`pd${i}`, 'island')),
                    player_2: Array.from({ length: 8 }, (_, i) => mtgCard(`qd${i}`, 'island')) },
            hand: { player_1: [mtgCard('fable', 'fable_of_the_mirror_breaker')], player_2: [] },
            battlefield: { player_1: [readyCreature('sailor', 'spectral_sailor'), artifact('l1', 'island', {})], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fable' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ch I: goblin shaman token
        s = drainStack(s); // chapter I's trigger now resolves off the stack (CR 603.3)
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'goblin_shaman_token')).toBe(true);
        // Round-trip to p1's next main1 → ch II (decline the rummage).
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        s = drainStack(s); // chapter II's trigger now resolves off the stack (CR 603.3) before posting the rummage choice
        const rummage = s.fields.pending_choices.find(c => c.entityId === 'fable_of_the_mirror_breaker_rummage');
        expect(rummage).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: null } }).state;
        // Another round-trip → ch III: transform.
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        s = drainStack(s); // chapter III's transform trigger now resolves off the stack (CR 603.3)
        const kiki = s.fields.battlefield.player_1!.find(c => c.id === 'fable')!;
        expect(kiki.entityId).toBe('reflection_of_kiki_jiki');
        // A flipped-in Kiki is a NEW object: summoning-sick this turn.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fable', abilityKey: 'mirror', targets: ['sailor'] }).error)
            .toContain('summoning sickness');
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        // Kiki copies the sailor (hasty, doomed).
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fable', abilityKey: 'mirror', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const copies = s.fields.battlefield.player_1!.filter(c => c.entityId === 'spectral_sailor');
        expect(copies).toHaveLength(2);
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s); // the doom sacrifice trigger now resolves off the stack (CR 603.3)
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'spectral_sailor')).toHaveLength(1); // copy sacrificed
    });

    it("Urza's Saga: gated mana, gated Constructs, chapter III tutor, then the sacrifice", () => {
        let s = makeState({
            deck: { player_1: [...Array.from({ length: 4 }, (_, i) => mtgCard(`pd${i}`, 'island')), mtgCard('petal', 'lotus_petal')],
                    player_2: Array.from({ length: 6 }, (_, i) => mtgCard(`qd${i}`, 'island')) },
            hand: { player_1: [mtgCard('saga', 'urzas_saga')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'saga' }).state; // enters: lore 1
        s = drainStack(s); // chapter I's trigger now resolves off the stack (CR 603.3)
        // Chapter I: taps for {C} — but Constructs need chapter II.
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'saga', abilityKey: 'c' }).error).toBeUndefined();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'saga', abilityKey: 'assemble' }).error)
            .toContain('chapter II');
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1'); // lore 2
        s = drainStack(s); // chapter II's trigger now resolves off the stack (CR 603.3)
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'saga', abilityKey: 'assemble' }).error)
            .not.toContain('chapter II');
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1'); // lore 3: tutor
        s = drainStack(s); // chapter III's trigger now resolves off the stack (CR 603.3) before posting the tutor choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('urzas_saga_relic');
        const relicPick = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'petal' } });
        expect(relicPick.error).toBeUndefined();
        s = relicPick.state;
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('petal');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('saga'); // sacrificed after III
    });

    it("Stormchaser's Talent: otter on entry, recall at level 2, otters per spell at level 3", () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCCCCCUUUR', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            hand: { player_1: [mtgCard('talent', 'stormchasers_talent')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'talent' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the chapter I (ETB otter) trigger now resolves off the stack (CR 603.3)
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'otter_token')).toHaveLength(1);
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'talent', abilityKey: 'level2' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the level-2 recall trigger now resolves off the stack (CR 603.3) before posting its choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('bolt');
        const lvl3 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'talent', abilityKey: 'level3' });
        expect(lvl3.error).toBeUndefined();
        s = lvl3.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Level 3: casting the bolt makes another otter.
        const boltCast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(boltCast.error).toBeUndefined();
        s = boltCast.state;
        // The cast fires TWO simultaneous triggers (otter prowess + storm
        // school) — same controller, so an order choice gates them.
        const order = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
        if (order) {
            const groups = JSON.parse(order.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: groups.map((_, i) => i) } }).state;
        }
        // Both triggers now sit on the stack (CR 603.3), above the bolt spell
        // itself — drain just those two (stop before the bolt would resolve).
        s = drainStack(s, () => null);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'otter_token')).toHaveLength(2);
    });

    it('Tamiyo investigates on attack and ascends on the third draw', () => {
        let s = makeState({
            floating: { player_1: 'CCU', player_2: '' },
            deck: { player_1: Array.from({ length: 5 }, (_, i) => mtgCard(`pd${i}`, 'island')), player_2: [] },
            battlefield: { player_1: [readyCreature('tam', 'tamiyo_inquisitive_student')], player_2: [] },
        });
        s.effects = [
            { instanceId: 't_i', sourceInstanceId: 'tam', sourceTemplateId: 'tamiyo_inquisitive_student', kind: 'trigger', key: 'investigate', order: 0 },
            { instanceId: 't_a', sourceInstanceId: 'tam', sourceTemplateId: 'tamiyo_inquisitive_student', kind: 'trigger', key: 'awakening', order: 0 },
        ];
        s = { ...s, fields: { ...s.fields, hand: { ...s.fields.hand, player_1: [mtgCard('fs', 'frantic_search')] } } } as MState;
        // Draws 1+2 via Frantic Search…
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const hand = s.fields.hand.player_1!.map(c => c.id);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: hand.slice(0, 2), untap: [] } }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tam')!.entityId).toBe('tamiyo_inquisitive_student');
        // …the third draw flips her.
        s = { ...s, fields: { ...s.fields, hand: { ...s.fields.hand, player_1: [...s.fields.hand.player_1!, mtgCard('opt1', 'opt')] } } } as MState;
        s = { ...s, counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'U' } } } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state; // Opt draws → 3rd
        s = drainStack(s); // the awakening trigger now resolves off the stack (CR 603.3)
        const tam = s.fields.battlefield.player_1!.find(c => c.id === 'tam')!;
        expect(tam.entityId).toBe('tamiyo_seasoned_scholar');
        expect(tam.counters?.loyalty).toBe(2);
    });
});
