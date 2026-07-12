// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('pending choices — the freeze and SUBMIT_CHOICE', () => {
    /** Bolt vs. Stutter up to the moment the pay-{2} choice is pending for p2
     *  (who has only 'R' floating — {2} unpayable without more lands). */
    function withPendingPayChoice() {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [mtgCard('stutter', 'spell_stutter')], player_2: [mtgCard('bolt', 'lightning_strike')] },
            battlefield: { player_1: [
                { ...mtgCard('isl1', 'island'), counters: { tapped: false } },
                { ...mtgCard('isl2', 'island'), counters: { tapped: false } },
            ], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl1' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl2' }).state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'stutter', targets: ['bolt'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // stutter resolves → choice posted
        expect(s.fields.pending_choices).toHaveLength(1);
        return s;
    }

    it('freezes every player-facing action for everyone — nobody has priority during a resolution', () => {
        const s = withPendingPayChoice();
        // Priority passing is frozen for BOTH players, so phases can't move.
        expect(act(s, 'EXCHANGE_PRIORITY', 'player_1').error).toMatch(/waiting/i);
        expect(act(s, 'EXCHANGE_PRIORITY', 'player_2').error).toMatch(/waiting/i);
        // So is casting — even for the chooser.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'x' }).error).toMatch(/waiting/i);
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'x' }).error).toMatch(/waiting/i);
        expect(act(s, 'PLAY_LAND', 'player_2', { cardId: 'x' }).error).toMatch(/waiting/i);
    });

    it('only the chooser may answer, and the answer must validate', () => {
        const s = withPendingPayChoice();
        // Wrong player.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: false } }).error)
            .toMatch(/player_2.*decision/i);
        // Malformed answer.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { maybe: true } }).error)
            .toMatch(/pay: boolean/i);
        // Willing but unable: {2} from a pool of 'R'.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } }).error)
            .toMatch(/cannot pay/i);
        // And with no choice pending at all, SUBMIT_CHOICE is meaningless.
        const clean = makeState({});
        expect(act(clean, 'SUBMIT_CHOICE', 'player_1', { answer: {} }).error)
            .toMatch(/no pending choice/i);
    });

    it('the chooser can tap lands mid-freeze WITHOUT priority, pay the {2}, and the spell survives', () => {
        // p1's turn. p2 flashes a Sailor into it; p1 counters with Stutter.
        // After the stutter resolves, priority would sit with p1 (active player)
        // — but the CHOICE belongs to p2, who must be able to raise mana anyway.
        let s = makeState({
            activePlayerId: 'player_1',
            floating: { player_1: 'UU', player_2: 'U' },
            hand: { player_1: [mtgCard('stutter', 'spell_stutter')], player_2: [mtgCard('sailor', 'spectral_sailor')] },
            battlefield: { player_1: [], player_2: [
                { ...mtgCard('mtn1', 'mountain'), counters: { tapped: false } },
                { ...mtgCard('mtn2', 'mountain'), counters: { tapped: false } },
            ] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;                              // p2 gets priority
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sailor' }).state;               // flash, off-turn
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'stutter', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // stutter resolves → pay {2}?

        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2');
        expect(s.counters.priority).toBe('player_1'); // the chooser does NOT hold priority

        // Mana abilities stay legal for the chooser (CR 605.3a) — and only the chooser.
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mtn1' }).error).toMatch(/waiting/i);
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'mtn1' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'mtn2' }).state;
        expect(s.counters.floating_mana.player_2).toBe('RR');

        const paid = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } });
        expect(paid.error).toBeUndefined();
        s = paid.state;
        expect(s.counters.floating_mana.player_2).toBe('');       // ransom paid
        expect(s.fields.pending_choices).toHaveLength(0);         // freeze lifted
        expect(s.fields.stack.map(c => c.id)).toEqual(['sailor']); // spell SURVIVES on the stack

        // Play resumes: both pass, the sailor resolves onto the battlefield.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });
});
