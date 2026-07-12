// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Aang, Swift Savior — flash flyer, airbend, waterbend transform', () => {
    // Flash-cast Aang and resolve him, returning the state with the airbend
    // (lift) choice pending.
    const flashInAang = (s: MState): MState => {
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'aang' });
        expect(cast.error).toBeUndefined();
        let t = cast.state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Aang resolves → ETB airbend
        return drainStack(t); // the airbend trigger resolves off the stack (CR 603.3) → posts lift choice
    };

    it('is a 2/3 flyer castable at flash speed', () => {
        let s = makeState({
            floating: { player_1: 'WUC' },
            hand: { player_1: [mtgCard('aang', 'aang_swift_savior')] },
            battlefield: { player_2: [] },
        });
        s = flashInAang(s);
        const aang = s.fields.battlefield.player_1!.find(c => c.id === 'aang')!;
        expect(aang).toBeDefined();
        expect(calculatePower(s, aang)).toBe(2);
        expect(calculateToughness(s, aang)).toBe(3);
        expect(hasKeyword(s, aang, 'flying')).toBe(true);
    });

    it('airbend: exiles an OTHER creature and grants its owner a {2} recast; self-target refused', () => {
        let s = makeState({
            floating: { player_1: 'WUC' },
            hand: { player_1: [mtgCard('aang', 'aang_swift_savior')] },
            battlefield: { player_2: [readyCreature('big', 'archon_of_cruelty')] },
        });
        s = flashInAang(s);
        const lift = s.fields.pending_choices.find(c => c.entityId === 'aang_swift_savior_lift')!;
        expect(lift).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'aang' } }).error)
            .toMatch(/other targets/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'big' } }).state;
        const exiled = s.fields.exile.player_2!.find(c => c.id === 'big')!;
        expect(exiled).toBeDefined();
        expect(exiled.counters!.grantedCastCost).toBe('2'); // owner may recast for {2}
        expect(exiled.counters!.impulsePlayableBy).toBe('player_2');
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
    });

    it('airbend can hit a SPELL on the stack — exiled with a {2} recast, its owner keeps it', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_2',
            floating: { player_1: 'WUC', player_2: 'R' },
            hand: { player_1: [mtgCard('aang', 'aang_swift_savior')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            battlefield: {},
        });
        // p2 casts a spell; p1 flashes Aang in response and airbends the spell.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority to p1
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'aang' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Aang resolves → airbend trigger on stack
        s = drainStack(s); // airbend trigger resolves → posts lift choice
        const lift = s.fields.pending_choices.find(c => c.entityId === 'aang_swift_savior_lift')!;
        expect(lift).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bolt' } }).state;
        // The bolt is countered-to-exile, not to the graveyard, and its owner keeps it.
        expect(s.fields.stack.some(c => c.id === 'bolt')).toBe(false);
        const exiled = s.fields.exile.player_2!.find(c => c.id === 'bolt')!;
        expect(exiled).toBeDefined();
        expect(exiled.counters!.grantedCastCost).toBe('2');
        expect(s.counters.health.player_1).toBe(20); // the bolt never dealt damage
    });

    it('"up to one": airbend may be declined, exiling nothing', () => {
        let s = makeState({
            floating: { player_1: 'WUC' },
            hand: { player_1: [mtgCard('aang', 'aang_swift_savior')] },
            battlefield: { player_2: [readyCreature('big', 'archon_of_cruelty')] },
        });
        s = flashInAang(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'aang_swift_savior_lift')).toBe(true);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state; // decline
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'big')).toBe(true);
    });

    it('waterbend {8}: transforms Aang into Aang and La in place', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCCC' },
            battlefield: { player_1: [readyCreature('aang', 'aang_swift_savior')], player_2: [] },
        });
        const wb = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'aang', abilityKey: 'waterbend', targets: [], payment: {} });
        expect(wb.error).toBeUndefined();
        s = drainStack(wb.state);
        const la = s.fields.battlefield.player_1!.find(c => c.id === 'aang')!;
        expect(la.entityId).toBe('aang_and_la'); // transformed in place, same instance id
    });

    it('BATCHED-candidates: airbend isolates exactly one of two spells stacked in one window; the other resolves', () => {
        // Aang is a self-guarded, singleton LEGENDARY ETB — two Aangs can't
        // coexist (the legend rule sacrifices one), so its airbend trigger never
        // fires as a multi-source batch. The batch that matters here is the pool
        // of legal candidates: two spells sit on the stack together and airbend
        // must exile the chosen one WITHOUT disturbing the other.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_2',
            floating: { player_1: 'WUC', player_2: 'RR' },
            hand: { player_1: [mtgCard('aang', 'aang_swift_savior')],
                    player_2: [mtgCard('b1', 'lightning_bolt'), mtgCard('b2', 'lightning_bolt')] },
            battlefield: {},
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'b1', targets: ['player_1'] }).state;
        // p2 keeps priority after casting, so it stacks a second bolt before either resolves.
        const cast2 = act(s, 'CAST_SPELL', 'player_2', { cardId: 'b2', targets: ['player_1'] });
        expect(cast2.error).toBeUndefined();
        s = cast2.state;
        expect(s.fields.stack.filter(c => c.id === 'b1' || c.id === 'b2')).toHaveLength(2); // both stacked
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority to p1
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'aang' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Aang resolves → airbend trigger
        s = drainStack(s); // airbend trigger resolves → posts lift choice
        expect(s.fields.pending_choices.some(c => c.entityId === 'aang_swift_savior_lift')).toBe(true);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'b2' } }).state; // exile only b2
        expect(s.fields.exile.player_2!.some(c => c.id === 'b2')).toBe(true);
        expect(s.fields.stack.some(c => c.id === 'b1')).toBe(true);  // b1 untouched, still on the stack
        // Resolve the remaining bolt: it deals its 3, the airbent one never did.
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(17); // exactly one bolt's 3 damage
    });
});
