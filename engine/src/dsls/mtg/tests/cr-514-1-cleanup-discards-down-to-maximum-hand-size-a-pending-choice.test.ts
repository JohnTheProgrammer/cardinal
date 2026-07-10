// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('CR 514.1 — cleanup discards down to maximum hand size (a pending choice)', () => {
    const nineCards = () => Array.from({ length: 9 }, (_, i) => mtgCard(`h${i + 1}`, 'island'));

    it('over-full hand at cleanup: the step holds until the active player chooses discards', () => {
        let s = makeState({ phaseId: 'end', hand: { player_1: nineCards(), player_2: [] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // end → cleanup, choice posted

        expect(s.turnState.phaseId).toBe('cleanup'); // held open — can't end mid-decision
        expect(s.fields.pending_choices).toHaveLength(1);
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_1');

        // Must discard EXACTLY the excess, and only cards actually in hand.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['h1'] } }).error)
            .toMatch(/exactly 2/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['h1', 'nope'] } }).error)
            .toMatch(/not in your hand/i);

        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['h3', 'h7'] } });
        expect(done.error).toBeUndefined();
        expect(done.delta.filter(a => a.type === 'DISCARD_CARD')).toHaveLength(2); // semantic event
        s = done.state;

        expect(s.fields.hand.player_1).toHaveLength(7);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['h3', 'h7']);
        // Cleanup ended and the turn passed the moment the obligation cleared.
        expect(s.turnState.activePlayerId).toBe('player_2');
        expect(s.turnState.phaseId).toBe('upkeep');
    });

    it('a legal hand sails through cleanup untouched', () => {
        let s = makeState({ phaseId: 'end', hand: { player_1: nineCards().slice(0, 7), player_2: [] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.turnState.activePlayerId).toBe('player_2'); // straight through to the next turn
        expect(s.fields.hand.player_1).toHaveLength(7);
    });
});
