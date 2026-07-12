// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10c gold batch', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 40; i++) {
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

    it('Psychic Frog: two frogs dealing combat damage each draw (batched pilfer)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: ['d1', 'd2', 'd3', 'd4'].map(x => mtgCard(x, 'island')), player_2: [] },
            battlefield: { player_1: [readyCreature('f1', 'psychic_frog'), readyCreature('f2', 'psychic_frog')], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'p1', sourceInstanceId: 'f1', sourceTemplateId: 'psychic_frog', kind: 'trigger', key: 'pilfer', order: 0 },
            { instanceId: 'p2', sourceInstanceId: 'f2', sourceTemplateId: 'psychic_frog', kind: 'trigger', key: 'pilfer', order: 1 },
        ] } as MState;
        s = declareAttackers(s, 'player_1', ['f1', 'f2']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers step
        s = declareBlockers(s, 'player_2', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage step: two pilfer triggers
        s = drive(s, () => null);
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2']);
        expect(s.counters.health.player_2).toBe(18); // two 1-power frogs to the face
    });

    it('Psychic Frog: discard a card puts a +1/+1 counter (gorge)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('spare', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('frog', 'psychic_frog')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'frog', abilityKey: 'gorge', targets: [], payment: { discard: ['spare'] } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'frog')!.counters!.plus1).toBe(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'spare')).toBe(true);
    });

    it('Psychic Frog: exile three from graveyard grants flying (slip)', () => {
        let s = makeState({
            graveyard: { player_1: ['g1', 'g2', 'g3'].map(x => mtgCard(x, 'island')), player_2: [] },
            battlefield: { player_1: [readyCreature('frog', 'psychic_frog')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'frog', abilityKey: 'slip', targets: [], payment: { exileFromGraveyard: ['g1', 'g2', 'g3'] } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'frog')!, 'flying')).toBe(true);
        expect((s.fields.exile.player_1 || []).map(c => c.id).sort()).toEqual(['g1', 'g2', 'g3']);
    });

    it("Kolaghan's Command: choose two — reclaim a creature card and bolt a player", () => {
        let s = makeState({
            floating: { player_1: 'BRC', player_2: '' }, // {1}{B}{R}
            hand: { player_1: [mtgCard('kc', 'kolaghans_command')], player_2: [] },
            graveyard: { player_1: [mtgCard('claw', 'hired_claw')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'kc', targets: ['claw', 'player_2'], options: ['reclaim', 'bolt'],
            optionTargets: { reclaim: ['claw'], bolt: ['player_2'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(handIds(s, 'player_1')).toContain('claw');
        expect(s.counters.health.player_2).toBe(18); // 2 damage
    });

    it("Kolaghan's Command: choose two — target player discards and destroy an artifact", () => {
        let s = makeState({
            floating: { player_1: 'BRC', player_2: '' },
            hand: { player_1: [mtgCard('kc', 'kolaghans_command')], player_2: [mtgCard('h1', 'island'), mtgCard('h2', 'island')] },
            battlefield: { player_2: [onField('rock', 'sol_ring', { tapped: false })], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'kc', targets: ['player_2', 'rock'], options: ['disrupt', 'smash'],
            optionTargets: { disrupt: ['player_2'], smash: ['rock'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → posts discard choice, destroys rock
        s = drive(s, (st, pc) => pc.entityId === 'liliana_of_the_veil_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_2', { answer: { discard: 'h1' } }).state : null);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'rock')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'h1')).toBe(true);
    });

    it('No More Lies: unpaid counter exiles the spell instead of the graveyard', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: 'WU', player_2: 'RR' },
            hand: { player_1: [mtgCard('nml', 'no_more_lies')], player_2: [mtgCard('bolt', 'lightning_strike')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // priority to p1 in response
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nml', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // No More Lies resolves → pay-or-counter to p2
        expect(s.fields.pending_choices).toHaveLength(1);
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        const inExile = Object.values(s.fields.exile).flat().some(c => c!.id === 'bolt');
        const inGrave = Object.values(s.fields.graveyard).flat().some(c => c!.id === 'bolt');
        expect(inExile).toBe(true);
        expect(inGrave).toBe(false);
    });

});
