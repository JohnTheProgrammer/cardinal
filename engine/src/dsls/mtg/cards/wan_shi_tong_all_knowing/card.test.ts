// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Wan Shi Tong, All-Knowing — coalesced library trigger + tuck', () => {
    const artifact = (id: string, e: string, counters: Record<string, unknown> = {}) => ({ ...mtgCard(id, e), counters } as MtgCardInstance);
    const bfCount = (s: MState, pid: string, e: string) => (s.fields.battlefield[pid] || []).filter(c => c.entityId === e).length;
    const islands = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => mtgCard(`${prefix}${i}`, 'island'));
    // Drain the ETB tuck chain: aim (controller picks the target), place (owner
    // picks top-2/bottom), order any simultaneous triggers, resolve the stack.
    const drain = (s: MState, aimTarget: string, position: string): MState => {
        for (let i = 0; i < 16; i++) {
            const c = s.fields.pending_choices[0];
            if (c?.entityId === 'wan_shi_tong_all_knowing_aim') { s = act(s, 'SUBMIT_CHOICE', c.counters!.chooser as string, { answer: { target: aimTarget } }).state; continue; }
            if (c?.entityId === 'wan_shi_tong_all_knowing_place') { s = act(s, 'SUBMIT_CHOICE', c.counters!.chooser as string, { answer: { position } }).state; continue; }
            if (c?.entityId === 'order_triggers') { const g = JSON.parse(c.counters!.groups as string) as unknown[]; s = act(s, 'SUBMIT_CHOICE', c.counters!.chooser as string, { answer: { order: g.map((_, gi) => gi) } }).state; continue; }
            if (c) break;
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    };

    it('ETB: target nonland permanent → its owner tucks it (2nd from top) + two Spirits', () => {
        let s = makeState({ floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('wst', 'wan_shi_tong_all_knowing')], player_2: [] },
            deck: { player_1: [], player_2: [mtgCard('d', 'island')] },
            battlefield: { player_1: [], player_2: [artifact('rock', 'sol_ring', { tapped: false })] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wst' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB fires
        s = drain(s, 'rock', 'second');
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['d', 'rock']); // 2nd from top
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(false);
        expect(bfCount(s, 'player_1', 'spirit_wst_token')).toBe(2); // its own tuck fired the coalesced trigger
    });

    it('coalesced (CR 603.2a): a FOUR-card library-put (Timetwister) fires the trigger ONCE → two Spirits', () => {
        let s = makeState({ floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('tw', 'timetwister'), mtgCard('a1', 'island'), mtgCard('a2', 'island')], player_2: [mtgCard('b1', 'island'), mtgCard('b2', 'island')] },
            deck: { player_1: islands('pd', 7), player_2: islands('od', 7) },
            battlefield: { player_1: [readyCreature('wst', 'wan_shi_tong_all_knowing')], player_2: [] } });
        s.effects = [mtgCrownStealRow('player_1'), { instanceId: 'wst_lib', sourceInstanceId: 'wst', sourceTemplateId: 'wan_shi_tong_all_knowing', kind: 'trigger', key: 'librarize', order: 0 }];
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tw' }).state;
        for (let i = 0; i < 10 && (s.fields.stack.length > 0 || s.fields.pending_choices.length > 0); i++) {
            const c = s.fields.pending_choices[0];
            if (c?.entityId === 'order_triggers') { const g = JSON.parse(c.counters!.groups as string) as unknown[]; s = act(s, 'SUBMIT_CHOICE', c.counters!.chooser as string, { answer: { order: g.map((_, gi) => gi) } }).state; continue; }
            if (c) break;
            s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
        }
        // 4 cards (a1,a2,b1,b2) entered libraries in ONE batch — per-card firing
        // would make 8 Spirits; the coalesce makes exactly 2.
        expect(bfCount(s, 'player_1', 'spirit_wst_token')).toBe(2);
    });

    it("its Spirits can't be blocked by, or block, non-Spirit creatures", () => {
        // Spirit attacks; a non-Spirit can't block it.
        let s = makeState({ phaseId: 'combat_start',
            battlefield: { player_1: [readyCreature('sp', 'spirit_wst_token')], player_2: [readyCreature('bear', 'grizzly_bears')] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = declareAttackers(s, 'player_1', ['sp']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'bear', attackerId: 'sp' }]).error).toMatch(/can't be blocked by a creature that isn't a Spirit/i);

        // Reverse: a non-Spirit attacks; the Spirit can't block it.
        let t = makeState({ activePlayerId: 'player_2', phaseId: 'combat_start',
            battlefield: { player_1: [readyCreature('sp', 'spirit_wst_token')], player_2: [readyCreature('bear', 'grizzly_bears')] } });
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = declareAttackers(t, 'player_2', ['bear']).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(declareBlockers(t, 'player_1', [{ blockerId: 'sp', attackerId: 'bear' }]).error).toMatch(/can't block a creature that isn't a Spirit/i);
    });

    it("place on the bottom: the tucked permanent goes under the owner's whole library", () => {
        let s = makeState({ floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('wst', 'wan_shi_tong_all_knowing')], player_2: [] },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'forest')] },
            battlefield: { player_1: [], player_2: [artifact('rock', 'sol_ring', { tapped: false })] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wst' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ETB fires
        s = drain(s, 'rock', 'bottom');
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['d1', 'd2', 'rock']); // under the whole library
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(false);
        expect(bfCount(s, 'player_1', 'spirit_wst_token')).toBe(2);
    });
});
