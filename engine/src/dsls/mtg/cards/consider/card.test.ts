// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Consider — surveil 1 (shared surveil boolean), then draw', () => {
    /** Consider cast and resolved: the surveil-1 choice pends for p1, Consider is
     *  in the graveyard, and the library is [top, deep] (index 0 = top). */
    function withPendingSurveil() {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('con', 'consider')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('deep', 'mountain')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'con' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Consider resolves → surveil choice
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'con')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(1);
        return s;
    }

    it('top-to-graveyard: bin the looked-at card, then draw the next card down', () => {
        let s = withPendingSurveil();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top')).toBe(true); // binned
        expect(handIds(s, 'player_1')).toEqual(['deep']); // draw took the post-surveil top
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual([]);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('top-stays: keep the looked-at card, then the draw takes it', () => {
        let s = withPendingSurveil();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: false } }).state;
        expect(handIds(s, 'player_1')).toEqual(['top']); // drew the card left on top
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['deep']);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top')).toBe(false);
    });

    it('empty library: no vacuous surveil choice, and the draw fizzles', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('con', 'consider')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'con' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices).toHaveLength(0); // nothing to surveil
        expect(handIds(s, 'player_1')).toEqual([]);       // the draw fizzled too
    });
});
