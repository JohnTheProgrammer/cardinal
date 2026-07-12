// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Carnage Interpreter — ETB hand-dump + investigate, low-hand static', () => {
    const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
    const clueIds = (s: MState) => (s.fields.battlefield.player_1 || []).filter(c => c.entityId === 'clue_token').map(c => c.id);

    it('ETB (batched siblings): discards the whole hand and makes four Clues', () => {
        let s = makeState({ floating: { player_1: 'RRR', player_2: '' },
            hand: { player_1: [mtgCard('ci', 'carnage_interpreter'), mtgCard('h1', 'island'), mtgCard('h2', 'island'), mtgCard('h3', 'island')], player_2: [] } });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ci' }); // 1(BR)(BR) paid RRR
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3)
        expect(handIds(s, 'player_1')).toHaveLength(0);                       // whole hand discarded
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['h1', 'h2', 'h3']);
        expect(clueIds(s)).toHaveLength(4);                                   // investigated four times
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ci')).toBe(true);
    });

    it('low-hand static: +2/+2 & menace at ≤1 card, off again once the hand refills', () => {
        let s = makeState({ floating: { player_1: 'RRRRRRR', player_2: '' },
            hand: { player_1: [mtgCard('ci', 'carnage_interpreter')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] } });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ci' }).state); // ETB: hand → 0, four Clues
        s = drainStack(s); // the ETB trigger now resolves off the stack (CR 603.3)
        const ci = () => s.fields.battlefield.player_1!.find(c => c.id === 'ci')!;
        expect(handIds(s, 'player_1')).toHaveLength(0);
        expect(calculatePower(s, ci())).toBe(5);                             // 3 + 2 (hand ≤ 1)
        expect(calculateToughness(s, ci())).toBe(5);
        expect(hasKeyword(s, ci(), 'menace')).toBe(true);
        // Crack two of its own Clues → draw 2 → hand = 2 (> 1) → back to a 3/3.
        for (const clue of clueIds(s).slice(0, 2)) {
            s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: clue, abilityKey: 'solve' }).state);
        }
        expect(handIds(s, 'player_1')).toHaveLength(2);
        expect(calculatePower(s, ci())).toBe(3);
        expect(hasKeyword(s, ci(), 'menace')).toBe(false);
    });
});
