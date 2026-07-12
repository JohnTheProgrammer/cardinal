// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 10c (white batch) — spot checks', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('Blood Artist drains through THE life-gain path → life_gained_this_turn, so Ocelot Pride makes a Cat', () => {
        // The bug: Blood Artist wrote health up inline, bypassing gainLife, so
        // life_gained_this_turn never moved and Ocelot Pride saw no lifegain.
        let s = makeState({
            activePlayerId: 'player_1',
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [
                readyCreature('ba', 'blood_artist'),
                readyCreature('pride', 'ocelot_pride'),
                readyCreature('victim', 'blood_artist'), // a 0/1 to kill
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []),
            { instanceId: 'drain_ba', sourceInstanceId: 'ba', sourceTemplateId: 'blood_artist', kind: 'trigger', key: 'drain', order: 0 },
            { instanceId: 'pride_op', sourceInstanceId: 'pride', sourceTemplateId: 'ocelot_pride', kind: 'trigger', key: 'pride', order: 0 },
        ] } as MState;
        // Shock the 0/1 → it dies → Blood Artist's drain fires (another creature died).
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['victim'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const drain = s.fields.pending_choices.find(c => c.entityId === 'blood_artist_drain_target');
        expect(drain).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;
        s = drainStack(s); // the stacked drain ability resolves
        // The gain routed through gainLife: health up AND the counter bumped.
        expect(s.counters.health.player_1).toBe(21);
        expect(s.counters.health.player_2).toBe(19);
        expect(s.counters.life_gained_this_turn.player_1).toBe(1);
        // Ocelot Pride's end step now sees the lifegain → at least one Cat.
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'cat_white_token').length)
            .toBeGreaterThanOrEqual(1);
    });

    it("Blood Artist under a cant_gain_life brand: the drain still damages but grants NO life", () => {
        let s = makeState({
            activePlayerId: 'player_1',
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [
                readyCreature('ba', 'blood_artist'),
                readyCreature('pride', 'ocelot_pride'),
                readyCreature('victim', 'blood_artist'),
            ], player_2: [] },
        });
        s = { ...s,
            counters: { ...s.counters, cant_gain_life: { player_1: true, player_2: false } },
            effects: [...(s.effects ?? []),
                { instanceId: 'drain_ba', sourceInstanceId: 'ba', sourceTemplateId: 'blood_artist', kind: 'trigger', key: 'drain', order: 0 },
                { instanceId: 'pride_op', sourceInstanceId: 'pride', sourceTemplateId: 'ocelot_pride', kind: 'trigger', key: 'pride', order: 0 },
            ] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['victim'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: 'player_2' } }).state;
        s = drainStack(s);
        // Drain landed; gain suppressed by the brand — no health, no counter.
        expect(s.counters.health.player_2).toBe(19);
        expect(s.counters.health.player_1).toBe(20);
        expect(s.counters.life_gained_this_turn.player_1).toBe(0);
        // …so Ocelot Pride makes no Cat this turn.
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'cat_white_token')).toHaveLength(0);
    });

    it("Voice of Victory: mobilize tokens attack tapped and die at end step; opponents can't cast on your turn", () => {
        let s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'combat_attackers',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [readyCreature('voice', 'voice_of_victory')], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'vm', sourceInstanceId: 'voice', sourceTemplateId: 'voice_of_victory', kind: 'trigger', key: 'mobilize', order: 0 },
        ] } as MState;
        s = declareAttackers(s, 'player_1', ['voice']).state;
        s = drainStack(s); // the mobilize trigger now resolves off the stack (CR 603.3)
        const warriors = s.fields.battlefield.player_1!.filter(c => c.entityId === 'warrior_red_token');
        expect(warriors).toHaveLength(2);
        expect(warriors.every(w => w.counters!.attacking === true && w.counters!.tapped === true)).toBe(true);
        // Opponent locked out mid-combat (their window, your turn).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['voice'] }).error)
            .toMatch(/Voice of Victory/);
        // Tokens die at the next end step.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // damage (1+1+1)
        expect(s.counters.health.player_2).toBe(17);
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s); // the end-step sacrifice trigger now resolves off the stack (CR 603.3)
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'warrior_red_token')).toHaveLength(0);
    });

    it('impending (Overlord of the Mistmoors): a non-creature until the last time counter falls', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island'), mtgCard('d5', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island'), mtgCard('q3', 'island'), mtgCard('q4', 'island'), mtgCard('q5', 'island')] },
            hand: { player_1: [mtgCard('lord', 'overlord_of_the_mistmoors')], player_2: [] },
        });
        const ic = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lord', method: 'impending' });
        if (ic.error) console.log('DBG impending', ic.error);
        s = ic.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // enters: two ETB triggers → order
        const iord = s.fields.pending_choices.find(c => c.entityId === 'order_triggers')!;
        const igrp = JSON.parse(iord.counters!.groups as string) as unknown[];
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: igrp.map((_, i) => i) } }).state;
        s = drainStack(s); // both ETB triggers now resolve off the stack (CR 603.3)
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'insect_flying_token')).toHaveLength(2);
        const lord = () => s.fields.battlefield.player_1!.find(c => c.id === 'lord')!;
        expect(currentTypes(s, lord())).not.toContain('creature');
        // Four of the controller's end steps later, it awakens.
        for (let i = 0; i < 4; i++) {
            s = passUntil(s, 'end', 'player_1');
            s = passUntil(s, 'upkeep', 'player_2');
            s = passUntil(s, 'upkeep', 'player_1');
        }
        expect((lord().counters!.time as number)).toBe(0);
        expect(currentTypes(s, lord())).toContain('creature');
    });

    it('waterbend: helpers tap to pay the generic (Aang\'s Iceberg melts for a scry)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'shock')], player_2: [] },
            battlefield: { player_1: [
                onField('berg', 'aangs_iceberg', { tapped: false }),
                readyCreature('c1', 'hired_claw'), onField('a1', 'mind_stone', { tapped: false }),
                readyCreature('c2', 'spectral_sailor'),
            ], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'berg', abilityKey: 'melt',
            payment: { tapHelpers: ['c1', 'a1', 'c2'] } });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.battlefield.player_1!.filter(c => c.counters?.tapped === true).map(c => c.id).sort())
            .toEqual(['a1', 'c1', 'c2']);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // scry 2 poses
        expect(s.fields.pending_choices).toHaveLength(1);
    });
});
