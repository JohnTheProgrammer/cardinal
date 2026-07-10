// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10k: reanimation auras (Animate Dead + Necromancy)', () => {
    const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
        ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;
    // Advance passing priority, answering order-triggers choices, until the end
    // step is reached AND settled (dooms have fired).
    const toSettledEnd = (s: MState, activePlayer: string): MState => {
        for (let i = 0; i < 60; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            if (pc && (pc.entityId === 'declare_attackers' || pc.entityId === 'declare_blockers')) {
                const answer = pc.entityId === 'declare_attackers' ? { attackerIds: [] } : { blocks: [] };
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            if (s.turnState.phaseId === 'end' && s.turnState.activePlayerId === activePlayer && s.fields.pending_choices.length === 0) return s;
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        return s;
    };

    it('Animate Dead: when the enchanted creature dies, the Aura goes to the graveyard (no double-sacrifice)', () => {
        // gut (2/2) reanimated + Animate Dead attached; a Shock kills gut. The
        // 704.5m SBA drags the Aura to the graveyard; sacrificeHostOnLeave sees
        // the host already gone and does NOT re-sacrifice (no crash).
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [
                withCounters(mtgCard('corpse', 'gut_true_soul_zealot'), {}),
                { ...mtgCard('ad', 'animate_dead'), counters: { attachedTo: 'corpse', attachedSeq: 1 } } as MtgCardInstance,
            ], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['corpse'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_2'); // shock resolves → gut dies
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'corpse')).toBe(true); // creature died
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ad')).toBe(true);     // Aura fell off
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ad')).toBe(false);
    });

    it('BATCHED: two doomed Necromancies at one end step each sacrifice themselves and their hosts', () => {
        // Two Necromancies (instant-flagged) attached to two creatures, both
        // doomed at the SAME END_STEP_BEGAN — one batch of two Aura-leaves each
        // firing a host sacrifice through the LEFT_BATTLEFIELD chokepoint.
        let s = makeState({ phaseId: 'main2', battlefield: { player_1: [
            withCounters(mtgCard('h1', 'gut_true_soul_zealot'), {}),
            withCounters(mtgCard('h2', 'spectral_sailor'), {}),
            { ...mtgCard('n1', 'necromancy'), counters: { attachedTo: 'h1', attachedSeq: 1, castAtInstantSpeed: true } } as MtgCardInstance,
            { ...mtgCard('n2', 'necromancy'), counters: { attachedTo: 'h2', attachedSeq: 2, castAtInstantSpeed: true } } as MtgCardInstance,
        ], player_2: [] },
            deck: { player_1: [mtgCard('l1', 'island')], player_2: [mtgCard('l2', 'island')] } });
        // Hand-built permanents skip entry, so arm both necro_doom rows by hand.
        s = { ...s, effects: [...(s.effects ?? []),
            { instanceId: 'necro_doom_n1', sourceInstanceId: 'n1', sourceTemplateId: 'necromancy', kind: 'trigger', key: 'necro_doom', order: 0 },
            { instanceId: 'necro_doom_n2', sourceInstanceId: 'n2', sourceTemplateId: 'necromancy', kind: 'trigger', key: 'necro_doom', order: 0 },
        ] } as MState;
        s = toSettledEnd(s, 'player_1');
        s = drainStack(s); // both necro_doom sacrifice triggers now resolve off the stack (CR 603.3)
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'necromancy')).toHaveLength(0); // both sacrificed
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['h1', 'h2', 'n1', 'n2']); // both hosts dragged down
    });
});
