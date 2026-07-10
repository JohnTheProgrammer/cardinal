// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Heartfire Hero — valiant, the latch, and dying at last-known power', () => {
    it('targeting it with your own spell grows it; it dies at its GROWN power', () => {
        // p1 shocks their own Hero: valiant fires at the CAST (2/2), then the
        // shock's 2 damage meets toughness 2 — it dies, and the death effect
        // deals the power it died with (2, counter included) to the opponent.
        // The Hero is CAST (not hand-built) so its valiant trigger registers.
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('hero', 'heartfire_hero'), mtgCard('sh', 'shock')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hero' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // hero resolves, trigger registers
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['hero'] }).state;
        // The valiant trigger now sits on the stack ABOVE the shock (CR 603.3)
        // — resolve just that one trigger (one priority round), leaving the
        // shock itself unresolved (it resolves explicitly further down).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const hero = s.fields.battlefield.player_1!.find(c => c.id === 'hero')!;
        expect(hero.counters!.plus1).toBe(1); // valiant fired when the spell was CAST
        expect(calculatePower(s, hero)).toBe(2);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock resolves
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'hero')).toBe(true);
        expect(s.counters.health.player_2).toBe(18); // died a 2/2 → dealt 2
    });

    it('valiant is once each turn: a countered first targeting still uses the latch', () => {
        let s = makeState({
            floating: { player_1: 'RRRRUU', player_2: '' },
            hand: { player_1: [mtgCard('hero', 'heartfire_hero'), mtgCard('s1', 'shock'), mtgCard('s2', 'shock'), mtgCard('st', 'spell_stutter')], player_2: [] },
        });
        const hero = () => s.fields.battlefield.player_1!.find(c => c.id === 'hero');
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hero' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // hero resolves, trigger registers
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['hero'] }).state;
        // The valiant trigger now sits on the stack ABOVE s1 (CR 603.3) —
        // resolve just that one trigger (one priority round); s1 stays
        // unresolved (it gets countered further down, still on the stack).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(hero()!.counters!.plus1).toBe(1); // first targeting: counter + latch

        // p1 counters their OWN shock; the Hero survives at 2/2, latch spent.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'st', targets: ['s1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // stutter resolves → pay choice (p1 controls the shock)
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: false } }).state;
        expect(hero()).toBeDefined();
        expect(hero()!.counters!.plus1).toBe(1);

        // Second targeting the same turn: NO second counter — and 2 damage now kills the 2/2.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['hero'] }).state;
        expect(hero()!.counters!.plus1).toBe(1); // latched
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'hero')).toBe(true);
        expect(s.counters.health.player_2).toBe(18);
    });
});
