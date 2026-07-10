// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Opt — scry 1 as a pending choice (information revealed mid-resolution)', () => {
    /** Opt cast and resolved: the scry choice is pending for p1, Opt is already
     *  in the graveyard, and the library is [top, deep] (index 0 = top). */
    function withPendingScry() {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('deep', 'mountain')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Opt resolves → scry choice
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'opt')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(1);
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_1');
        return s;
    }

    it('bottom: the top card goes under the library, then the draw takes the next card', () => {
        let s = withPendingScry();
        // The scry is the CASTER's own decision — but it depends on what the top
        // card turned out to be, so it could not ride the cast payload.
        expect(act(s, 'EXCHANGE_PRIORITY', 'player_2').error).toMatch(/waiting/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { toBottom: true } }).error)
            .toMatch(/decision/i);

        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: true } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['deep']); // drew what was second
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['top']);  // old top is now the bottom
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('keep: the draw takes the card that was looked at', () => {
        let s = withPendingScry();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['top']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['deep']);
    });

    it('an empty library skips the scry entirely — no vacuous choice is posted', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt', 'opt')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices).toHaveLength(0); // nothing to look at, nothing to decide
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'opt')).toBe(true);
        expect(s.fields.hand.player_1).toHaveLength(0);   // the draw fizzled too (empty library)
    });
});
