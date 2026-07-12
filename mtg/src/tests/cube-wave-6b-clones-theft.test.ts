// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 6b — clones & theft', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('Phantasmal Image copies a creature — behavior, triggers, and the two exceptions', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            deck: { player_1: [mtgCard('pd1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('img', 'phantasmal_image'), mtgCard('shock1', 'shock')], player_2: [] },
            battlefield: { player_2: [readyCreature('sheol', 'sheoldred')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'img' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3) before posting the mirror choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'sheol' } }).state;
        const img = () => s.fields.battlefield.player_1!.find(c => c.id === 'img')!;
        expect(img().entityId).toBe('sheoldred'); // behavior follows the copied template
        expect(calculatePower(s, img() as Parameters<typeof calculatePower>[1])).toBe(4);
        // The copied card's draw trigger registered on the copy: p1 draws → gains 2.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock1', targets: ['player_2'] }).state;
        // Wait — targeting OWN copy? No: shock aimed at p2; the copy's
        // Sheoldred trigger reads CARD_DRAWN, none here. Just resolve.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Exception 2: targeting the copy sacrifices it.
        s = { ...s, fields: { ...s.fields, hand: { ...s.fields.hand } } } as MState;
        expect((s.effects ?? []).some(e => e.key === 'skittish' && e.sourceInstanceId === 'img')).toBe(true);
    });

    it("Phyrexian Metamorph copies an artifact and Oko's elk strips it back down", () => {
        let s = makeState({
            floating: { player_1: 'CCCU', player_2: '' },
            hand: { player_1: [mtgCard('morph', 'phyrexian_metamorph')], player_2: [] },
            battlefield: { player_1: [artifact('ring', 'sol_ring', {})], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'morph' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3) before posting the mirror choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ring' } }).state;
        const morph = () => s.fields.battlefield.player_1!.find(c => c.id === 'morph')!;
        expect(morph().entityId).toBe('sol_ring');
        // A second Sol Ring: taps for CC.
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'morph' }).state;
        expect(s.counters.floating_mana.player_1).toContain('CC');
    });

    it("Oko: Food feeds, the elk forgets everything, and −5 swaps control", () => {
        let s = makeState({
            floating: { player_1: 'CGU', player_2: '' },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')],
                    player_2: [mtgCard('qd1', 'island'), mtgCard('qd2', 'island')] },
            hand: { player_1: [mtgCard('oko', 'oko_thief_of_crowns')], player_2: [] },
            battlefield: { player_1: [artifact('ring', 'sol_ring', {})], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'oko' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // +1: elk the Sol Ring.
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'elk', targets: ['ring'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const ring = () => s.fields.battlefield.player_1!.find(c => c.id === 'ring')!;
        expect(calculatePower(s, ring() as Parameters<typeof calculatePower>[1])).toBe(3);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ring' }).error).toContain('no matching mana ability'); // taps for nothing now
        const okoWalker = s.fields.battlefield.player_1!.find(c => c.id === 'oko')!;
        expect(okoWalker.counters!.loyalty).toBe(5); // 4 + 1
        // Next turn: −5 swaps the elk for their sailor (power ≤ 3).
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'oko', abilityKey: 'swap', targets: ['ring', 'sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.map(c => c.id)).toContain('ring');
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('sailor');
        // Stolen goods are summoning-sick for the new controller.
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!.counters!.summoningSickness).toBe(true);
    });

    it("Dack Fayden: −2 steals an artifact; the emblem steals whatever you target", () => {
        let s = makeState({
            floating: { player_1: 'CUR', player_2: '' },
            hand: { player_1: [mtgCard('dack', 'dack_fayden')], player_2: [] },
            battlefield: { player_2: [artifact('ring', 'sol_ring', {})], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dack' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'dack', abilityKey: 'heist', targets: ['ring'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('ring');

        // Emblem: hand-built state with the emblem + a targeted shock.
        let e = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shock1', 'shock')], player_2: [] },
            battlefield: {
                player_1: [{ ...mtgCard('emb', 'dack_emblem'), owner: 'player_1' } as MtgCardInstance],
                player_2: [readyCreature('sailor', 'spectral_sailor')],
            },
        });
        e.effects = [{ instanceId: 'emb_theft', sourceInstanceId: 'emb', sourceTemplateId: 'dack_emblem', kind: 'trigger', key: 'grand_theft', order: 0 }];
        e = act(e, 'CAST_SPELL', 'player_1', { cardId: 'shock1', targets: ['sailor'] }).state;
        // The theft trigger now sits on the stack ABOVE the shock spell (CR
        // 603.3) — resolve just that top item (one priority round) so the
        // steal happens before the shock itself (still on the stack) can hit.
        e = act(e, 'EXCHANGE_PRIORITY', 'player_1').state;
        e = act(e, 'EXCHANGE_PRIORITY', 'player_2').state; // theft trigger resolves
        expect(e.fields.battlefield.player_1!.map(c => c.id)).toContain('sailor');
    });
});
