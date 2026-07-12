// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Monster Role — attachment lifecycle SBAs', () => {
    it('the Role dies with its host (and, being a token, ceases entirely)', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'R', player_2: 'R' },
            hand: { player_1: [mtgCard('mr', 'monstrous_rage')], player_2: [mtgCard('sh', 'shock')] },
            battlefield: { player_1: [readyCreature('claw', 'elvish_mystic')], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mr', targets: ['claw'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Role attached: claw is 4/2 with trample
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'monster_role')).toBe(true);

        // Post-resolution, priority sits with the active player (p2): cast directly.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['claw'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // 2 damage ≥ toughness 2: claw dies

        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);            // Role detached and gone
        expect(s.fields.graveyard.player_1!.some(c => c.entityId === 'monster_role')).toBe(false); // ceased
        expect((s.effects ?? []).some(e => e.key === 'role_buff')).toBe(false); // aura swept
    });

    it('a second Role on the same host replaces the first (uniqueness SBA)', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('m1', 'monstrous_rage'), mtgCard('m2', 'monstrous_rage')], player_2: [] },
            battlefield: { player_1: [readyCreature('claw', 'elvish_mystic')], player_2: [] },
        });
        for (const id of ['m1', 'm2']) {
            s = act(s, 'CAST_SPELL', 'player_1', { cardId: id, targets: ['claw'] }).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        const roles = s.fields.battlefield.player_1!.filter(c => c.entityId === 'monster_role');
        expect(roles).toHaveLength(1); // older Role sacrificed, then ceased
        const claw = s.fields.battlefield.player_1!.find(c => c.id === 'claw')!;
        expect(calculateToughness(s, claw)).toBe(2); // exactly ONE +1/+1 applies
    });

    it('grants trample to the enchanted creature (the second half of the Role text)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('mr', 'monstrous_rage')], player_2: [] },
            battlefield: { player_1: [readyCreature('claw', 'elvish_mystic')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mr', targets: ['claw'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Role attaches
        const claw = s.fields.battlefield.player_1!.find(c => c.id === 'claw')!;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'monster_role')).toBe(true);
        expect(hasKeyword(s, claw, 'trample')).toBe(true); // "and has trample"
    });
});
