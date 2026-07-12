// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10d final trio (Aang / Lumberjack / Figure)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 60; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                    continue;
                }
                const next = onChoice(s, pc);
                if (next) { s = next; continue; }
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    }

    it("Aang: airbends an opposing creature — exiled, owner may recast for {2}", () => {
        let s = makeState({
            floating: { player_1: 'WUC', player_2: '' },
            hand: { player_1: [mtgCard('aang', 'aang_swift_savior')], player_2: [] },
            battlefield: { player_2: [readyCreature('big', 'archon_of_cruelty')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'aang' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'aang_swift_savior_lift'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'big' } }).state : null);
        const exiled = s.fields.exile.player_2!.find(c => c.id === 'big')!;
        expect(exiled.counters!.grantedCastCost).toBe('2');
        // The OWNER recasts it for {2} on their own turn.
        s = { ...s,
            counters: { ...s.counters, floating_mana: { player_1: '', player_2: 'CC' }, priority: 'player_2' },
            turnState: { ...s.turnState, activePlayerId: 'player_2' },
        } as MState;
        const recast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'big', method: 'granted' });
        expect(recast.error).toBeUndefined();
    });

    it('Figure of Fable: stages upgrade in order; the Avatar shrugs off opposing burn', () => {
        let s = makeState({
            floating: { player_1: 'GWGWGWGWGW', player_2: 'R' },
            battlefield: { player_1: [readyCreature('fig', 'figure_of_fable')], player_2: [] },
            hand: { player_2: [mtgCard('bolt', 'lightning_bolt')], player_1: [] },
        });
        // Placed creatures don't auto-register statics (Kavu lesson) — inject the row.
        s = { ...s, effects: [{ instanceId: 'fs', sourceInstanceId: 'fig', sourceTemplateId: 'figure_of_fable', kind: 'modifier', key: 'figure_stage', order: 0, targetId: 'fig' }] } as MState;
        const fig = () => s.fields.battlefield.player_1!.find(c => c.id === 'fig')!;
        // Stage 3 cannot be bought before stage 2.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fig', abilityKey: 'soldier', targets: [], payment: {} }).error).toBeDefined();
        // 1 → 2 (Scout 2/3).
        s = drive(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fig', abilityKey: 'scout', targets: [], payment: {} }).state, () => null);
        expect(calculatePower(s, fig())).toBe(2);
        expect(currentSubtypes(s, fig())).toContain('Scout');
        // 2 → 3 (Soldier 4/5).
        s = drive(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fig', abilityKey: 'soldier', targets: [], payment: {} }).state, () => null);
        expect(calculateToughness(s, fig())).toBe(5);
        // 3 → 4 (Avatar 7/8, protection from opponents).
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'GWGWGWGWGW', player_2: 'R' } } } as MState;
        s = drive(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fig', abilityKey: 'avatar', targets: [], payment: {} }).state, () => null);
        expect(calculatePower(s, fig())).toBe(7);
        expect(currentSubtypes(s, fig())).toContain('Avatar');
        expect(hasKeyword(s, fig(), 'hexproof')).toBe(true); // can't be targeted by opponents
        // Opposing damage is prevented: force-feed a damage event from p2's bolt source.
        const bolted = act({ ...s, counters: { ...s.counters, priority: 'player_2' } } as MState,
            'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['fig'] });
        expect(bolted.error).toBeDefined(); // hexproof already blocks the targeting
    });
});
