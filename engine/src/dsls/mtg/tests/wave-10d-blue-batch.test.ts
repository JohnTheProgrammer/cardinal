// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10d blue batch', () => {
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
    const row = (iid: string, src: string, tpl: string, key: string, order: number) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, kind: 'trigger', key, order });

    it('Emry: affinity discounts the cast, ETB mills 4, tap grants a same-turn graveyard artifact cast', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' }, // 2U minus affinity-2 = U
            hand: { player_1: [mtgCard('em', 'emry_lurker_of_the_loch')], player_2: [] },
            deck: { player_1: ['m1', 'm2', 'm3', 'm4'].map(x => mtgCard(x, 'island')).concat([mtgCard('deep', 'forest')]), player_2: [] },
            battlefield: { player_1: [onField('a1', 'sol_ring'), onField('a2', 'sol_ring')], player_2: [] },
            graveyard: { player_1: [mtgCard('gyart', 'sol_ring')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'em' });
        expect(cast.error).toBeUndefined(); // affinity for 2 artifacts paid the {2}
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Emry resolves → mill 4
        s = drive(s, () => null);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('m4');
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['deep']);
        // {T}: grant a cast on the graveyard Sol Ring, then cast it (method 'granted').
        const emry = s.fields.battlefield.player_1!.find(c => c.entityId === 'emry_lurker_of_the_loch')!;
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === emry.id ? { ...c, counters: { ...c.counters, summoningSickness: false } } : c) } } } as MState;
        const grant = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: emry.id, abilityKey: 'unearth', targets: ['gyart'], payment: {} });
        expect(grant.error).toBeUndefined();
        s = drive(grant.state, () => null);
        const recast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gyart', method: 'granted' });
        expect(recast.error).toBeUndefined();
        s = recast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gyart')).toBe(true);
    });

    it('Sewer-veillance Cam: ETB may tap a creature; sacrificing it draws two and re-fires on leave', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('cam', 'sewer_veillance_cam')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_2: [readyCreature('foe', 'psychic_frog')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cam' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'sewer_veillance_cam_twist'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'foe', tap: true } }).state : null);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'foe')!.counters!.tapped).toBe(true);
        // Sacrifice: draws two; the LEAVE trigger re-fires (decline it).
        const cam = s.fields.battlefield.player_1!.find(c => c.entityId === 'sewer_veillance_cam')!;
        const sac = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: cam.id, abilityKey: 'review', targets: [], payment: {} });
        expect(sac.error).toBeUndefined();
        s = drive(sac.state, (st, pc) => pc.entityId === 'sewer_veillance_cam_twist'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state : null);
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2']);
    });
});
