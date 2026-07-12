// Per-card oracle test for Emperor of Bones — co-located with card.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Emperor of Bones', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } }
            if (s.fields.stack.length > 0) {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            break;
        }
        return s;
    }
    // Advance from main1 into combat, answering the reap choice as it posts.
    const intoCombat = (s: MState, answer: (pc: MtgCardInstance) => Record<string, unknown> | null): MState => {
        for (let i = 0; i < 40 && s.turnState.phaseId !== 'combat_attackers'; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state; continue;
            }
            if (pc && pc.entityId === 'emperor_of_bones_reap') {
                const a = answer(pc);
                if (a) { const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: a }); if (r.error) throw new Error(r.error); s = r.state; continue; }
            }
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error); s = r.state;
        }
        return s;
    };

    it('combat start: exiles a target graveyard card and stamps the jailedBy link', () => {
        let s = makeState({
            phaseId: 'main1',
            graveyard: { player_1: [], player_2: [mtgCard('gy', 'shock')] },
            battlefield: { player_1: [onField('emp', 'emperor_of_bones')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('harvest_emp', 'emp', 'emperor_of_bones', 'harvest')] } as MState;
        s = intoCombat(s, () => ({ target: 'gy' }));
        const exiled = s.fields.exile.player_2!.find(c => c.id === 'gy');
        expect(exiled).toBeDefined();
        expect(exiled!.counters!.jailedBy).toBe('emp');
    });

    it('combat start: "up to one" can be DECLINED — nothing is exiled', () => {
        let s = makeState({
            phaseId: 'main1',
            graveyard: { player_1: [], player_2: [mtgCard('gy', 'shock')] },
            battlefield: { player_1: [onField('emp', 'emperor_of_bones')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('harvest_emp', 'emp', 'emperor_of_bones', 'harvest')] } as MState;
        s = intoCombat(s, () => ({ target: null }));
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'gy')).toBe(true);
    });

    it('TOTALITY: with every graveyard empty, the reap choice is satisfiability-skipped (never posts)', () => {
        let s = makeState({
            phaseId: 'main1',
            graveyard: { player_1: [], player_2: [] },
            battlefield: { player_1: [onField('emp', 'emperor_of_bones')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('harvest_emp', 'emp', 'emperor_of_bones', 'harvest')] } as MState;
        // Advance into combat; if a reap choice ever posts, this throws.
        s = intoCombat(s, () => { throw new Error('reap choice posted despite empty graveyards'); });
        expect(s.turnState.phaseId).toBe('combat_attackers');
        expect(s.fields.pending_choices.some(c => c.entityId === 'emperor_of_bones_reap')).toBe(false);
    });

    it('BATCHED combat start: two Emperors on one COMBAT_BEGAN each post their own reap, both exile', () => {
        let s = makeState({
            phaseId: 'main1',
            graveyard: { player_1: [], player_2: [mtgCard('g1', 'shock'), mtgCard('g2', 'lightning_bolt')] },
            battlefield: { player_1: [onField('e1', 'emperor_of_bones'), onField('e2', 'emperor_of_bones')], player_2: [] },
        });
        s = { ...s, effects: [
            trigRow('harvest_e1', 'e1', 'emperor_of_bones', 'harvest'),
            trigRow('harvest_e2', 'e2', 'emperor_of_bones', 'harvest'),
        ] } as MState;
        const targets = ['g1', 'g2'];
        let i = 0;
        s = intoCombat(s, () => ({ target: targets[i++] }));
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['g1', 'g2']);
        // Each is jailed by a distinct Emperor.
        const jailers = new Set(s.fields.exile.player_2!.map(c => c.counters!.jailedBy));
        expect(jailers.size).toBe(2);
    });

    it('Adapt 2 reanimates a creature card exiled with it (haste + finality), then it dies at the next end step', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            battlefield: { player_1: [onField('emp', 'emperor_of_bones')], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields, exile: { player_1: [
            { ...mtgCard('dead', 'llanowar_elves'), counters: { jailedBy: 'emp' } } as MtgCardInstance,
        ], player_2: [] } },
        // The reanimate rides the COUNTERS_PLACED observer now (oracle: ANY
        // +1/+1 counters put on him, not just his own adapt — retrospective G3).
        effects: [trigRow('march_emp', 'emp', 'emperor_of_bones', 'bone_march')] } as MState;
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'adapt', payment: {} });
        expect(a.error).toBeUndefined();
        s = drive(a.state, (st, pc) => pc.entityId === 'emperor_of_bones_raise'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'dead' } }).state : null);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'emp')!.counters!.plus1).toBe(2);
        const dead = s.fields.battlefield.player_1!.find(c => c.id === 'dead');
        expect(dead).toBeDefined();
        expect(dead!.counters!.finality).toBe(true);
        expect(hasKeyword(s, dead!, 'haste')).toBe(true);
        s = passUntil(s, 'end');
        s = drive(s, () => null);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'dead')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'dead')).toBe(false);
    });

    it('Adapt is a no-op if Emperor already has a +1/+1 counter (no raise offered)', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            battlefield: { player_1: [onField('emp', 'emperor_of_bones', { tapped: false, summoningSickness: false, damage: 0, plus1: 2 })], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields, exile: { player_1: [
            { ...mtgCard('dead', 'llanowar_elves'), counters: { jailedBy: 'emp' } } as MtgCardInstance,
        ], player_2: [] } },
        // The reanimate rides the COUNTERS_PLACED observer now (oracle: ANY
        // +1/+1 counters put on him, not just his own adapt — retrospective G3).
        effects: [trigRow('march_emp', 'emp', 'emperor_of_bones', 'bone_march')] } as MState;
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'emp', abilityKey: 'adapt', payment: {} });
        expect(a.error).toBeUndefined();
        s = drive(a.state, () => { throw new Error('raise offered despite existing +1/+1 counter'); });
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'emp')!.counters!.plus1).toBe(2); // unchanged
        expect(s.fields.exile.player_1!.some(c => c.id === 'dead')).toBe(true); // still jailed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'dead')).toBe(false);
    });
});
