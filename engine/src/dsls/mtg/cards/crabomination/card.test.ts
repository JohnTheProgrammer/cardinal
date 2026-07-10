// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Crabomination', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('Emerge: sacrificing an artifact pays {5}{B}{B} reduced by its mana value', () => {
        // Sol Ring (MV 1) → 5BB − 1 = 4BB (6 pips): exactly BBBBBB.
        let s = makeState({
            floating: { player_1: 'BBBBBB', player_2: '' },
            hand: { player_1: [mtgCard('crab', 'crabomination')], player_2: [] },
            battlefield: { player_1: [artifact('sol', 'sol_ring', { tapped: false })], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'crab', method: 'emerge', payment: { sacrifice: ['sol'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        // Sol Ring sacrificed; the REDUCED 4BB consumed all 6 black (5BB would need 7).
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sol')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sol')).toBe(false);
        expect(s.counters.floating_mana.player_1).toBe('');
        expect(s.fields.stack.some(c => c.id === 'crab')).toBe(true);
    });

    it('Emerge: a higher-mana-value artifact reduces the cost more', () => {
        // Basalt Monolith (MV 3) → 5BB − 3 = 2BB (4 pips): exactly BBBB.
        let s = makeState({
            floating: { player_1: 'BBBB', player_2: '' },
            hand: { player_1: [mtgCard('crab', 'crabomination')], player_2: [] },
            battlefield: { player_1: [artifact('bas', 'basalt_monolith', { tapped: true })], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'crab', method: 'emerge', payment: { sacrifice: ['bas'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bas')).toBe(true);
        expect(s.counters.floating_mana.player_1).toBe('');
        expect(s.fields.stack.some(c => c.id === 'crab')).toBe(true);
    });

    it('Emerge is inert for the normal cast: {4}{B}{B} pays with no sacrifice', () => {
        let s = makeState({
            floating: { player_1: 'BBBBBB', player_2: '' },
            hand: { player_1: [mtgCard('crab', 'crabomination')], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'crab' }); // default method
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('');
        expect(res.state.fields.stack.some(c => c.id === 'crab')).toBe(true);
    });

    it('ETB: target opponent exiles top-of-library + a random graveyard card + a random hand card', () => {
        let s = makeState({
            floating: { player_1: 'BBBBBB', player_2: '' },
            hand: {
                player_1: [mtgCard('crab', 'crabomination')],
                player_2: [mtgCard('h1', 'island'), mtgCard('h2', 'mountain'), mtgCard('h3', 'forest')],
            },
            deck: { player_1: [], player_2: [mtgCard('d0', 'swamp'), mtgCard('d1', 'plains')] },
            graveyard: {
                player_1: [],
                player_2: [mtgCard('g1', 'shock'), mtgCard('g2', 'nights_whisper'), mtgCard('g3', 'duress')],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'crab' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolve → ETB → generateRandom → exile
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3)

        const exiled = s.fields.exile.player_1!.map(c => c.id).sort();
        // One card from each of the three zones, all into the CASTER's exile.
        expect(exiled).toHaveLength(3);
        // Top of library is deterministic; the graveyard/hand picks are seeded.
        expect(exiled).toContain('d0');
        expect(exiled).toEqual(['d0', 'g1', 'h3']); // seeded picks for seed 'mtg-b'
        // Each carries the {0} free-cast grant tying them to the crab's group.
        for (const id of exiled) {
            const c = s.fields.exile.player_1!.find(x => x.id === id)!;
            expect(c.counters!.grantedCastCost).toBe('0');
            expect(c.counters!.grantedCastMethod).toBe('granted');
        }
        // Each source zone lost exactly its one card.
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['d1']);
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['g2', 'g3']);
        expect(s.fields.hand.player_2!.map(c => c.id).sort()).toEqual(['h1', 'h2']);
    });

    it('Free cast: the caster may cast ONE exiled spell for {0}; the latch strips the rest', () => {
        let s = makeState({
            // 8 black: 6 pays the crab's {4}{B}{B}, leaving BB to prove the free cast spends nothing.
            floating: { player_1: 'BBBBBBBB', player_2: '' },
            hand: { player_1: [mtgCard('crab', 'crabomination')], player_2: [mtgCard('nwC', 'nights_whisper')] },
            deck: {
                player_1: [mtgCard('lib1', 'island'), mtgCard('lib2', 'island'), mtgCard('lib3', 'island')],
                player_2: [mtgCard('nwA', 'nights_whisper'), mtgCard('rest', 'plains')],
            },
            graveyard: { player_1: [], player_2: [mtgCard('nwB', 'nights_whisper')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'crab' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // crab enters → three Night's Whispers exiled
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3)

        const exiledIds = s.fields.exile.player_1!.map(c => c.id).sort();
        expect(exiledIds).toEqual(['nwA', 'nwB', 'nwC']);

        // Cast the top-of-library one (nwA) for {0} — the leftover pool is untouched.
        const health0 = s.counters.health.player_1!;
        const floatBefore = s.counters.floating_mana.player_1;
        expect(floatBefore).toBe('BB');
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nwA', method: 'granted' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.stack.some(c => c.id === 'nwA')).toBe(true);
        expect(s.counters.floating_mana.player_1).toBe('BB'); // free — no mana spent
        // The strip-latch trigger now sits on the stack ABOVE nwA (CR 603.3) —
        // resolve just that one trigger, leaving nwA itself unresolved.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;

        // The single-cast latch stripped the free-cast from the SIBLINGS.
        const nwB = s.fields.exile.player_1!.find(c => c.id === 'nwB')!;
        const nwC = s.fields.exile.player_1!.find(c => c.id === 'nwC')!;
        expect(nwB.counters!.grantedCastTurn).toBe(-1);
        expect(nwC.counters!.grantedCastTurn).toBe(-1);

        // Resolve nwA (draw 2 / lose 2), then a SECOND free cast is rejected.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_1).toBe(health0 - 2);
        const second = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nwB', method: 'granted' });
        expect(second.error).toBeDefined();
    });
});

describe('CARD_CONTINUATION trampoline', () => {
    const trampoline = mtgDsl.gameActions['CARD_CONTINUATION']!;

    it('dispatches to the named card continuation (crabomination.exile)', () => {
        // Only a library card to exile (deterministic top; no rolls needed).
        const s = makeState({
            deck: { player_1: [], player_2: [mtgCard('d0', 'swamp'), mtgCard('d1', 'plains')] },
        });
        const out = trampoline.execute(s, {
            type: 'CARD_CONTINUATION',
            payload: { templateId: 'crabomination', key: 'exile', opp: 'player_2', controller: 'player_1', crab: 'crab_inst' },
        });
        // The crab `exile` continuation ran: it grants the free-cast and moves
        // the top of library ('d0') to the CONTROLLER's exile, plus installs the
        // crab_latch delayed trigger.
        expect(out.some(a => a.type === 'MOVE_ENTITY' && (a.payload as any).entityId === 'd0' && (a.payload as any).toField === 'exile' && (a.payload as any).toPlayerId === 'player_1')).toBe(true);
        expect(out.some(a => a.type === 'MODIFY_ENTITY_COUNTER' && (a.payload as any).counterKey === 'grantedCastCost')).toBe(true);
        expect(out.some(a => a.type === 'ADD_EFFECT')).toBe(true);
    });

    it("throws on a typo'd continuation key", () => {
        const s = makeState({});
        expect(() => trampoline.execute(s, {
            type: 'CARD_CONTINUATION',
            payload: { templateId: 'crabomination', key: 'exilee', opp: 'player_2', controller: 'player_1', crab: 'crab_inst' },
        })).toThrow(/no continuation 'exilee'/);
    });

    it('rejects direct external dispatch (internalOnly)', () => {
        const s = makeState({});
        const res = act(s, 'CARD_CONTINUATION', 'player_1', { templateId: 'crabomination', key: 'exile', opp: 'player_2', controller: 'player_1', crab: 'crab_inst' });
        expect(res.error).toMatch(/internal and cannot be dispatched directly/);
    });
});
