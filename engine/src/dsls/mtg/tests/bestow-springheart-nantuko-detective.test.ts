// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Bestow — Springheart Nantuko + Detective\'s Phoenix', () => {
    const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
    // choiceTemplateId(cardId, key) = `${cardId}_${key}` (mtg/types.ts).
    const choiceTemplateId = (cardId: string, key: string) => `${cardId}_${key}`;
    const landfallChoices = (s: MState) => s.fields.pending_choices.filter(c =>
        c.entityId === choiceTemplateId('springheart_nantuko', 'landfall_pay'));

    it("bestow rejects a non-creature target and a bare untargeted default cast that names one", () => {
        const s = makeState({ floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('sh', 'springheart_nantuko')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('rock', 'sol_ring'), counters: { tapped: false } } as MtgCardInstance], player_2: [] } });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', method: 'bestow', targets: ['rock'] }).error).toMatch(/target one creature/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['rock'] }).error).toMatch(/targets nothing/i);
    });

    it('host leaves → the bestowed permanent becomes a creature (704.5m), not binned', () => {
        // Cast for bestow onto a 1/1 (pumped to 2/2), then shock it dead.
        let s = makeState({ floating: { player_1: 'GGR', player_2: '' },
            hand: { player_1: [mtgCard('sh', 'springheart_nantuko'), mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('host', 'spectral_sailor')], player_2: [] } });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', method: 'bestow', targets: ['host'] }).state);
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'sh')!)).toBe(false);
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['host'] }).state); // 2 to the pumped 2/2 → dies
        const sh = s.fields.battlefield.player_1!.find(c => c.id === 'sh')!;
        expect(sh).toBeDefined();                                  // still on the battlefield
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sh')).toBe(false);
        expect(sh.counters?.attachedTo ?? '').toBe('');            // detached
        expect(isCreatureNow(s, sh)).toBe(true);                   // and a creature again
    });
});
