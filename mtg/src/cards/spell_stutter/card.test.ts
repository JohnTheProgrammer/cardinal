// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Spell Stutter — countering via the stack (the make-or-break demo)', () => {
    it('bolt → response window → tap for mana → counter → LIFO → the bolt never resolves', () => {
        // p2's main phase: p2 has a bolt and RR floating; p1 has two untapped
        // Islands on the battlefield and Spell Stutter (1U) in hand.
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [mtgCard('stutter', 'spell_stutter')], player_2: [mtgCard('bolt', 'lightning_strike')] },
            battlefield: { player_1: [
                { ...mtgCard('isl1', 'island'), counters: { tapped: false } },
                { ...mtgCard('isl2', 'island'), counters: { tapped: false } },
            ], player_2: [] },
        });

        // p2 casts Obliterating Bolt at p1 and passes.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.priority).toBe('player_1'); // p1's response window

        // p1, in response — stack occupied, not p1's turn — taps for mana and counters.
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl1' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl2' }).state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'stutter', targets: ['bolt'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.stack.map(c => c.id)).toEqual(['bolt', 'stutter']); // counter sits on top
        expect(s.counters.floating_mana.player_1).toBe('');                 // 1U paid from UU

        // Both players pass: Spell Stutter (top) resolves first — and posts the
        // "pay {2} or it's countered" choice to the bolt's controller (p2).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices).toHaveLength(1);
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2');
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'stutter')).toBe(true); // stutter itself is done

        // p2 spent RR down to R casting the bolt — {2} is unpayable. Decline.
        const declined = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } });
        expect(declined.error).toBeUndefined();
        s = declined.state;

        expect(declined.delta.some(a => a.type === 'SPELL_COUNTERED')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.counters.health.player_1).toBe(20); // the bolt NEVER resolved
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);    // countered, unresolved
        expect(s.turnState.phaseId).toBe('main1'); // still p2's main — play continues

        // And the phase only advances on the next clean pass-around.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.turnState.phaseId).toBe('combat_start');
    });

    it('a counter whose target was already countered fizzles (counter-chain)', () => {
        // Hand-built stack, bottom-to-top: bolt (at p1), stutterA (at bolt),
        // stutterB (at bolt). B resolves first and counters the bolt; A then
        // finds its target gone and fizzles by the ordinary rule.
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_2', targets: 'player_1' } };
        const stutterA = { ...mtgCard('stA', 'spell_stutter'), counters: { controller: 'player_1', targets: 'bolt' } };
        const stutterB = { ...mtgCard('stB', 'spell_stutter'), counters: { controller: 'player_1', targets: 'bolt' } };
        let s = makeState({ activePlayerId: 'player_2', stack: [bolt, stutterA, stutterB] });

        // Round 1: B resolves — p2 (no floating mana) declines, bolt countered.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        expect(s.fields.stack.map(c => c.id)).toEqual(['stA']);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);

        // Round 2: A fizzles — its target is no longer on the stack. A fizzled
        // counter never poses its choice: no decision is pending.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'stA')).toBe(true);
        expect(s.counters.health.player_1).toBe(20); // nothing ever resolved
        expect(s.counters.health.player_2).toBe(20);
    });

    it('rejects countering something that is not on the stack', () => {
        const s = makeState({ floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('stutter', 'spell_stutter')], player_2: [] } });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'stutter', targets: ['player_2'] }).error)
            .toMatch(/not a spell on the stack/i);
    });

    // Regression (dogfood 2026-07-07): a HUMAN countering the bot's spell with
    // any "counter unless you pay N" (all now the shared `pay_or_counter` choice)
    // left the bot owing that choice. Its answer table was keyed on the STALE id
    // `spell_stutter_pay`, so it returned null → the match drain stalled → hard
    // deadlock. The bot must always answer a choice it owes.
    it('the greedy bot answers pay_or_counter (does not deadlock the match)', () => {
        // p2's Bolt on the stack, the pay-{2} choice pending for p2, p2 tapped out.
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_2', targets: 'player_1' } };
        const choice = { id: 'poc', entityId: 'pay_or_counter', name: 'Pay the ransom, or your spell is countered',
            types: ['choice'], counters: { chooser: 'player_2', spell: 'bolt', amount: 2 } } as unknown as MtgCardInstance;
        let s = makeState({ activePlayerId: 'player_2', stack: [bolt],
            battlefield: { player_1: [], player_2: [{ ...mtgCard('mt', 'mountain'), counters: { tapped: true } }] } });
        s = { ...s, fields: { ...s.fields, pending_choices: [choice] } };

        const action = greedyMtgBot(s, 'player_2');
        expect(action?.type).toBe('SUBMIT_CHOICE');                 // NOT null — the bug was a hang
        expect((action as unknown as { payload: { answer: { pay: boolean } } }).payload.answer.pay).toBe(false); // tapped out → decline
        expect(dispatch(mtgDsl, s, action!).error).toBeUndefined(); // and the host accepts it
    });

    it('the greedy bot PAYS the ransom when it can afford it', () => {
        const bolt = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_2', targets: 'player_1' } };
        const choice = { id: 'poc', entityId: 'pay_or_counter', name: 'Pay the ransom, or your spell is countered',
            types: ['choice'], counters: { chooser: 'player_2', spell: 'bolt', amount: 2 } } as unknown as MtgCardInstance;
        let s = makeState({ activePlayerId: 'player_2', stack: [bolt], battlefield: { player_1: [], player_2: [
            { ...mtgCard('mt1', 'mountain'), counters: { tapped: false } },
            { ...mtgCard('mt2', 'mountain'), counters: { tapped: false } },
        ] } });
        s = { ...s, fields: { ...s.fields, pending_choices: [choice] } };

        const action = greedyMtgBot(s, 'player_2');
        expect((action as unknown as { payload: { answer: { pay: boolean } } }).payload.answer.pay).toBe(true); // two untapped Mountains → pay {2}
        expect(dispatch(mtgDsl, s, action!).error).toBeUndefined();
    });
});

describe('Spell Stutter — printed text complete (the Faerie clause)', () => {
    it('costs {1} less when you control a Faerie', () => {
        const faerie = { ...mtgCard('fae', 'faerie_token'), counters: { tapped: false, summoningSickness: true } };
        const s = makeState({
            hand: { player_1: [mtgCard('st', 'spell_stutter')], player_2: [] },
            battlefield: { player_1: [faerie], player_2: [] },
        });
        const stutter = s.fields.hand.player_1!.find(c => c.id === 'st')!;
        expect(castingCost(s, stutter, 'player_1')).toBe('U');
        // The Faerie is the CASTER's: p2 casting a stutter gets no discount.
        expect(castingCost(s, stutter, 'player_2')).toBe('1U');
    });
});
