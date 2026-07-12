// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('spree — the modal convention (Phantom Interference, Three Steps Ahead)', () => {
    it('spree requires at least one mode — bare {U} is rejected by the generic guard', () => {
        const s = makeState({ floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('pi', 'phantom_interference')], player_2: [] } });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', targets: [] }).error)
            .toMatch(/at least 1/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', targets: [], options: ['counter'] }).error)
            .toMatch(/requires 1 target/i); // targeted mode demands its target
    });

    it('Phantom Interference: spirit mode mints; counter mode reuses the pay-{2} choice', () => {
        // p2 casts Shock at p1; p1 responds with BOTH modes.
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UUUUU', player_2: 'R' },
            hand: { player_1: [mtgCard('pi', 'phantom_interference')], player_2: [mtgCard('sh', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'pi', targets: ['sh'], options: ['spirit', 'counter'],
            optionTargets: { counter: ['sh'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.counters.floating_mana.player_1).toBe(''); // U + {3} + {1} = five mana
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves

        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'spirit_token')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(1); // Spell Stutter's pay template, reused
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sh')).toBe(true); // countered
        expect(s.counters.health.player_1).toBe(20);
    });

    it('CR 608.2b: every target illegal → the WHOLE spree fizzles, token mode included', () => {
        // Stack bottom-to-top: shock ← phantom(spirit+counter@shock) ← stutter@shock.
        // Stutter resolves first and kills the shock; phantom then finds its only
        // target illegal and fizzles ENTIRELY — no Spirit token.
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UUUUUUU', player_2: 'R' },
            hand: { player_1: [mtgCard('pi', 'phantom_interference'), mtgCard('st', 'spell_stutter')], player_2: [mtgCard('sh', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'pi', targets: ['sh'], options: ['spirit', 'counter'], optionTargets: { counter: ['sh'] },
        }).state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'st', targets: ['sh'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // stutter resolves → pay choice
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state; // shock dies
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // active player holds priority post-resolution
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // phantom resolves… fizzles

        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'spirit_token')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'pi')).toBe(true);
    });

    it('Three Steps Ahead: copy mode mints a printed-values copy; draw mode ends in a discard choice', () => {
        let s = makeState({
            floating: { player_1: 'UUUUUUUU', player_2: '' },
            hand: { player_1: [mtgCard('tsa', 'three_steps_ahead')], player_2: [] },
            deck: { player_1: [mtgCard('t1', 'island'), mtgCard('t2', 'mountain'), mtgCard('t3', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...readyCreature('bb', 'brineborn_cutthroat'), counters: { plus1: 2, tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'tsa', targets: ['bb'], options: ['copy', 'draw'], optionTargets: { copy: ['bb'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.counters.floating_mana.player_1).toBe('UU'); // U + {3} + {2} = 6 paid from 8
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves: copy + draws + choice

        const copy = s.fields.battlefield.player_1!.find(c => c.entityId === 'brineborn_cutthroat' && c.id !== 'bb')!;
        expect(copy).toBeDefined();
        expect((copy as { isToken?: boolean }).isToken).toBe(true);
        expect(calculatePower(s, copy)).toBe(2); // PRINTED values — the +1/+1 counters are not copied

        expect(s.fields.hand.player_1).toHaveLength(2); // drew two
        expect(s.fields.pending_choices).toHaveLength(1);
        const inHand = s.fields.hand.player_1![0]!.id;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: [inHand] } }).state;
        expect(s.fields.hand.player_1).toHaveLength(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === inHand)).toBe(true);
    });
});
