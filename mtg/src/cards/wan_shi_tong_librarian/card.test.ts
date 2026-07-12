// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Wan Shi Tong, Librarian — library-event triggers', () => {
    const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
    const artifact = (id: string, e: string, counters: Record<string, unknown> = {}) => ({ ...mtgCard(id, e), counters } as MtgCardInstance);
    // Drain the tail: fail-to-find any pending search, order any simultaneous
    // triggers, then resolve whatever sits on the stack.
    const settle = (s: MState): MState => {
        for (let i = 0; i < 30; i++) {
            const c = s.fields.pending_choices[0];
            if (c?.entityId === 'fetch_land_search') { s = act(s, 'SUBMIT_CHOICE', c.counters!.chooser as string, { answer: { cardId: null } }).state; continue; }
            if (c?.entityId === 'order_triggers') { const g = JSON.parse(c.counters!.groups as string) as unknown[]; s = act(s, 'SUBMIT_CHOICE', c.counters!.chooser as string, { answer: { order: g.map((_, gi) => gi) } }).state; continue; }
            if (c) break;
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    };

    it('ETB: put X +1/+1 counters on him, then draw floor(X/2)', () => {
        let s = makeState({ floating: { player_1: 'UUUUUU', player_2: '' },
            hand: { player_1: [mtgCard('w', 'wan_shi_tong_librarian')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] } });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'w', x: 4 }); // XUU with X=4 → 4UU = 6
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        const w = s.fields.battlefield.player_1!.find(c => c.id === 'w')!;
        expect(w.counters?.plus1).toBe(4);
        expect(calculatePower(s, w)).toBe(5); // 1 + 4
        expect(handIds(s, 'player_1')).toEqual(['d1', 'd2']); // drew floor(4/2) = 2
    });

    it('an opponent searching their library → a +1/+1 counter and a card', () => {
        let s = makeState({ floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('w', 'wan_shi_tong_librarian')], player_2: [] },
            deck: { player_1: [mtgCard('draw1', 'forest')], player_2: [] },
            battlefield: { player_1: [], player_2: [artifact('strand', 'flooded_strand', { tapped: false })] } });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'w', x: 0 }).state); // flash-cast, X=0
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'w')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority → player_2
        s = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'strand', abilityKey: 'fetch' }).state;
        s = settle(s); // fetch resolves → LIBRARY_SEARCHED → Librarian's counter+draw
        const w = s.fields.battlefield.player_1!.find(c => c.id === 'w')!;
        expect(w.counters?.plus1).toBe(1);
        expect(handIds(s, 'player_1')).toContain('draw1');
    });

    it('repeated firings accumulate (the counter-writer is additive, not set)', () => {
        // Wan Shi Tong is Legendary, so a literal two-sources-one-event batch is
        // impossible (the legend rule bins the duplicate). Instead: one Librarian,
        // two opponent searches → plus1 climbs 1→2 and the controller draws twice.
        // The handler uses relative `add 1`, so no snapshot clobber across firings.
        let s = makeState({ floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('w', 'wan_shi_tong_librarian')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'forest'), mtgCard('d2', 'forest')], player_2: [] },
            battlefield: { player_1: [], player_2: [artifact('strandA', 'flooded_strand', { tapped: false }), artifact('strandB', 'flooded_strand', { tapped: false })] } });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'w', x: 0 }).state);
        for (const strand of ['strandA', 'strandB']) {
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority → player_2
            s = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: strand, abilityKey: 'fetch' }).state;
            s = settle(s);
        }
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'w')!.counters?.plus1).toBe(2);
        expect(handIds(s, 'player_1')).toEqual(expect.arrayContaining(['d1', 'd2']));
    });

    it("the controller's OWN library search does NOT trigger it (opponents only)", () => {
        let s = makeState({ floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('w', 'wan_shi_tong_librarian')], player_2: [] },
            deck: { player_1: [mtgCard('pl', 'plains'), mtgCard('extra', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('strand', 'flooded_strand', { tapped: false })], player_2: [] } });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'w', x: 0 }).state); // flash-cast, X=0
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'w')).toBe(true);
        // player_1 searches THEIR OWN library (their fetchland) — the guard is
        // "an opponent searches", so no counter and no bonus draw.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'strand', abilityKey: 'fetch' }).state;
        s = settle(s);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'w')!.counters?.plus1 ?? 0).toBe(0);
    });
});
