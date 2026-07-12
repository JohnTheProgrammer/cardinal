// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Repeated modal — Mystic + Fiery Confluence', () => {
    it('Mystic Confluence: must choose exactly three, and the same target twice is illegal', () => {
        const base = makeState({ activePlayerId: 'player_1', phaseId: 'main1', priority: 'player_1',
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mystic_confluence')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] } });
        expect(act(base, 'CAST_SPELL', 'player_1', { cardId: 'mc', modes: ['draw', 'draw'], modeTargets: [null, null], targets: [] }).error).toMatch(/exactly 3/i);
        expect(act(base, 'CAST_SPELL', 'player_1', { cardId: 'mc', modes: ['bounce', 'bounce', 'draw'], modeTargets: ['bear', 'bear', null], targets: ['bear'] }).error).toMatch(/more than one mode/i);
    });

    it('Fiery Confluence: 2-to-each-opponent twice + destroy target artifact', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1', priority: 'player_1',
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fiery_confluence')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('rock', 'sol_ring'), counters: { tapped: false } } as MtgCardInstance] } });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', modes: ['burn_opponents', 'burn_opponents', 'destroy_artifact'], modeTargets: [null, null, 'rock'], targets: ['rock'] });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.counters.health.player_2).toBe(16); // 2 + 2
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(false); // destroyed
    });
});
