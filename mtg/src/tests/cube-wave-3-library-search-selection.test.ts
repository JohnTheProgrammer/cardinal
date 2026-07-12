// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 3 — library search & selection', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    /** No reveal entry may point at a card still inside any library. */
    const expectNoDeckLeak = (s: MState) => {
        const deckIds = new Set(s.players.flatMap(p => (s.fields.deck[p] || []).map(c => c.id)));
        const leaked = (s.reveals ?? []).filter(r => deckIds.has(r.entityId));
        expect(leaked).toHaveLength(0);
    };

    it('Expedition Map: the tutored land is revealed to all players ("reveal it")', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            deck: { player_1: [mtgCard('isl', 'island'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [artifact('map', 'expedition_map', { tapped: false })], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart', payment: {} }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → search posted
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isl' } });
        expect(res.error).toBeUndefined();
        // "reveal it": a public reveal of the tutored land is emitted this resolution.
        expect(res.delta.some(a => a.type === 'REVEAL_ENTITY'
            && (a.payload as { entityIds?: string[] })?.entityIds?.includes('isl')
            && (a.payload as { toPlayers?: unknown })?.toPlayers === 'all')).toBe(true);
        expect(res.state.fields.hand.player_1!.some(c => c.id === 'isl')).toBe(true); // and it lands in hand
    });

    it('a fetchland cracks: tap + 1 life + sacrifice, typed search, untapped arrival, shuffle + conceal', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('isl', 'island'), mtgCard('mnt', 'mountain'), mtgCard('pln', 'plains')], player_2: [] },
            battlefield: { player_1: [artifact('strand', 'flooded_strand', { tapped: false })], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'strand', abilityKey: 'fetch' }).state;
        expect(s.counters.health.player_1).toBe(19);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['strand']); // sacrificed at activation
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → search posted
        const search = s.fields.pending_choices[0]!;
        expect(search.entityId).toBe('fetch_land_search');
        // The searcher sees their library while choosing.
        expect((s.reveals ?? []).filter(r => r.entityId === 'isl')).toHaveLength(1);
        // A Mountain is not a Plains/Island — rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mnt' } }).error).toContain('does not match');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isl' } }).state;
        const isl = s.fields.battlefield.player_1!.find(c => c.id === 'isl')!;
        expect(isl.counters?.tapped).toBe(false); // Flooded Strand fetches untapped
        expect(s.fields.deck.player_1!).toHaveLength(2);
        expectNoDeckLeak(s);
    });

    it('a restricted search may fail to find; an unrestricted one may not (Demonic Tutor)', () => {
        // Fail-to-find on the fetch (restricted) — legal even with matches present.
        let s = makeState({
            deck: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('strand', 'flooded_strand', {})], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'strand', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).state;
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
        expectNoDeckLeak(s);

        // Demonic Tutor is unrestricted: null is rejected while cards remain.
        let d = makeState({
            floating: { player_1: 'CB', player_2: '' },
            deck: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            hand: { player_1: [mtgCard('dt', 'demonic_tutor')], player_2: [] },
        });
        d = act(d, 'CAST_SPELL', 'player_1', { cardId: 'dt' }).state;
        d = act(d, 'EXCHANGE_PRIORITY', 'player_1').state;
        d = act(d, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(d, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).error).toContain('must find');
        d = act(d, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bolt' } }).state;
        expect(d.fields.hand.player_1!.map(c => c.id)).toContain('bolt');
        expectNoDeckLeak(d);
    });

    it('Vampiric Tutor: any card to the TOP, then lose 2', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            hand: { player_1: [mtgCard('vt', 'vampiric_tutor')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bolt' } }).state;
        expect(s.fields.deck.player_1![0]!.id).toBe('bolt'); // on top, post-shuffle
        expect(s.counters.health.player_1).toBe(18);
        // The tutored card stays known to its owner (revealed), the rest do not.
        expect((s.reveals ?? []).some(r => r.entityId === 'bolt')).toBe(true);
        expect((s.reveals ?? []).some(r => r.entityId === 'd1')).toBe(false);
    });

    it("Green Sun's Zenith: X gates mana value, arrives on the battlefield, zenith shuffles itself away", () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            deck: { player_1: [mtgCard('birds', 'birds_of_paradise'), mtgCard('isl', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('gsz', 'green_suns_zenith')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gsz', x: 1 }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isl' } }).error).toContain('does not match');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'birds' } }).state;
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('birds');
        // GSZ went back into the library, not the graveyard.
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.deck.player_1!.map(c => c.id)).toContain('gsz');
    });

    it("Sensei's Top: draw and hop on top; Bazaar churns the hand", () => {
        let s = makeState({
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'mountain')], player_2: [] },
            battlefield: { player_1: [artifact('top', 'senseis_divining_top', { tapped: false }), artifact('bz', 'bazaar_of_baghdad', { tapped: false })], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'top', abilityKey: 'spin' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['a']); // drew a
        expect(s.fields.deck.player_1![0]!.id).toBe('top');            // Top on top
        // Bazaar: draw 2 (top + b), then discard 3 (whole hand of 3).
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bz', abilityKey: 'bazaar' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!).toHaveLength(3);
        const hand = s.fields.hand.player_1!.map(c => c.id);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: hand } }).state;
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);
        // The drawn Top was discarded from hand — a card, not a permanent.
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['a', 'b', 'top']);
    });
});
