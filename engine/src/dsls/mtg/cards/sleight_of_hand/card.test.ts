// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Sleight of Hand — look at two, keep one, bottom the other', () => {
    it('reveals both to the caster, honors the pick, bottoms the other', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('soh', 'sleight_of_hand')], player_2: [] },
            deck: { player_1: [mtgCard('t1', 'island'), mtgCard('t2', 'mountain'), mtgCard('t3', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'soh' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → choice

        expect(s.fields.pending_choices).toHaveLength(1);
        const casterView = playerView(mtgDsl, s, 'player_1');
        expect(casterView.fields.deck.player_1!.slice(0, 2).map((c: { id: string }) => c.id)).toEqual(['t1', 't2']); // the look
        const oppView = playerView(mtgDsl, s, 'player_2');
        expect(oppView.fields.deck.player_1!.every(c => (c as unknown as { hidden?: boolean }).hidden === true)).toBe(true);

        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toHand: 't3' } }).error)
            .toMatch(/one of the two/i); // t3 wasn't looked at
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toHand: 't2' } }).state;

        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['t2']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['t3', 't1']); // t1 went under
        expect(s.reveals ?? []).toHaveLength(0);
    });

    it('a single-card library skips the choice — no decision exists', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('soh', 'sleight_of_hand')], player_2: [] },
            deck: { player_1: [mtgCard('only', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'soh' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['only']);
    });
});
