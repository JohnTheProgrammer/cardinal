// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 4 — the land base', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('a fetched shockland still shocks: Polluted Delta → Watery Grave, pay 2, untapped', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('wg', 'watery_grave'), mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('delta', 'polluted_delta', {})], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'delta', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'wg' } }).state; // Watery Grave is an Island Swamp
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3) before posting its choice
        // The chokepoint fired PERMANENT_ENTERED → the shock choice is pending.
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(17); // 1 (fetch) + 2 (shock)
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'wg')!.counters?.tapped).toBe(false);

        // Declining enters it tapped instead.
        let t = makeState({
            deck: { player_1: [mtgCard('wg', 'watery_grave')], player_2: [] },
            hand: { player_1: [], player_2: [] },
        });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'wg' }).error
            ? t : t; // not in hand — play path covered below with a hand copy
        let u = makeState({ hand: { player_1: [mtgCard('wg2', 'watery_grave')], player_2: [] } });
        u = act(u, 'PLAY_LAND', 'player_1', { cardId: 'wg2' }).state;
        u = drainStack(u); // the ETB trigger now resolves off the stack (CR 603.3) before posting its choice
        u = act(u, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(u.fields.battlefield.player_1!.find(c => c.id === 'wg2')!.counters?.tapped).toBe(true);
        expect(u.counters.health.player_1).toBe(20);
    });

    it("verge: the conditional color needs the right basic type — and the auto-plan knows it", () => {
        // No Mountain/Forest: Thornspire's {G} is illegal, and a {G} spell
        // cannot be auto-planned off it.
        let s = makeState({
            hand: { player_1: [mtgCard('birds', 'birds_of_paradise')], player_2: [] },
            battlefield: { player_1: [artifact('verge', 'thornspire_verge', {})], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'g' }).error).toContain('activate only if');
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'birds' }).error).toContain('not enough mana');
        // {R} still works.
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'r' }).error).toBeUndefined();
        // With a Forest, {G} unlocks and the cast plans through it.
        let t = makeState({
            hand: { player_1: [mtgCard('birds', 'birds_of_paradise')], player_2: [] },
            battlefield: { player_1: [artifact('verge', 'thornspire_verge', {}), artifact('f1', 'forest', { tapped: true })], player_2: [] },
        });
        t = act(t, 'CAST_SPELL', 'player_1', { cardId: 'birds' }).state;
        expect(t.fields.stack).toHaveLength(1);
    });

    it('triome: three types, enters tapped, fetchable, cycles for {3}', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('zagoth', 'zagoth_triome')], player_2: [] },
        });
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'zagoth' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['zagoth']);

        let t = makeState({
            deck: { player_1: [mtgCard('zag2', 'zagoth_triome')], player_2: [] },
            battlefield: { player_1: [artifact('delta', 'polluted_delta', {})], player_2: [] },
        });
        t = act(t, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'delta', abilityKey: 'fetch' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'zag2' } }).state; // Swamp type matches Delta
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'zag2')!.counters?.tapped).toBe(true); // triomes enter tapped
    });

    it('hidden-resource mana is never auto-planned: horizon land and Ancient Tomb demand explicit taps', () => {
        const s = makeState({
            hand: { player_1: [mtgCard('birds', 'birds_of_paradise')], player_2: [] },
            battlefield: { player_1: [artifact('canopy', 'horizon_canopy', {})], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'birds' }).error).toContain('not enough mana');
        let t = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'canopy', abilityKey: 'g' }).state;
        expect(t.counters.health.player_1).toBe(19); // paid the life
        t = act(t, 'CAST_SPELL', 'player_1', { cardId: 'birds' }).state; // cast off the float
        expect(t.fields.stack).toHaveLength(1);

        let tomb = makeState({ battlefield: { player_1: [artifact('tomb', 'ancient_tomb', {})], player_2: [] } });
        tomb = act(tomb, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tomb' }).state;
        expect(tomb.counters.floating_mana.player_1).toBe('CC');
        expect(tomb.counters.health.player_1).toBe(18); // 2 damage
    });

    it('Wasteland spares basics; Strip Mine does not', () => {
        let s = makeState({
            battlefield: {
                player_1: [artifact('waste', 'wasteland', {}), artifact('mine', 'strip_mine', {})],
                player_2: [artifact('isl', 'island', {}), artifact('tundra1', 'tundra', {})],
            },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'waste', abilityKey: 'waste', targets: ['isl'] }).error)
            .toContain('basic land');
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'waste', abilityKey: 'waste', targets: ['tundra1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('tundra1');
        // Strip Mine happily eats the basic.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mine', abilityKey: 'strip', targets: ['isl'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('isl');
    });

    it("Boseiju channels from hand: destroys the opponent's nonbasic and offers their compensation search", () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            deck: { player_2: [mtgCard('comp', 'island')], player_1: [] },
            hand: { player_1: [mtgCard('bose', 'boseiju_who_endures')], player_2: [] },
            battlefield: { player_2: [artifact('tundra1', 'tundra', {})], player_1: [] },
        });
        s = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'bose', targets: ['tundra1'] }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['bose']); // discard is the cost
        expect(s.fields.stack).toHaveLength(1); // respondable
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('tundra1');
        // Compensation: the OPPONENT owns the search (and may decline).
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2');
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { cardId: 'comp' } }).state;
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('comp');
    });
});
