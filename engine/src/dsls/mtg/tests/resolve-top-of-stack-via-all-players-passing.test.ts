// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('RESOLVE_TOP_OF_STACK (via all players passing)', () => {
    it('resolves after both players pass: effect lands, spell to graveyard, priority to active player', () => {
        let s = act(makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'lightning_strike')] },
        }), 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // caster passes
        expect(s.counters.health.player_1).toBe(20);        // still pending
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // all passed → resolve
        expect(res.error).toBeUndefined();
        s = res.state;

        expect(res.delta.some(a => a.type === 'RESOLVE_TOP_OF_STACK')).toBe(true);
        expect(s.counters.health.player_1).toBe(17);         // 3 damage landed
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.counters.priority).toBe('player_2');        // back to the active player
        expect(s.counters.consecutive_passes).toBe(0);
        expect(s.turnState.phaseId).toBe('main1');           // resolution ≠ phase advance
    });

    it('resolves LIFO — the most recently added stack object resolves first', () => {
        // Hand-built: two bolts already on the stack (bottom 'a' hits p1, top 'b' hits p2).
        const a = { ...mtgCard('a', 'lightning_strike'), counters: { controller: 'player_1', targets: 'player_1' } };
        const b = { ...mtgCard('b', 'lightning_strike'), counters: { controller: 'player_1', targets: 'player_2' } };
        let s = makeState({ stack: [a, b] });

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // all pass → TOP (b) resolves
        expect(s.counters.health.player_2).toBe(17);
        expect(s.counters.health.player_1).toBe(20);       // a still pending
        expect(s.fields.stack.map(c => c.id)).toEqual(['a']);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // all pass again → a resolves
        expect(s.counters.health.player_1).toBe(17);
        expect(s.fields.stack).toHaveLength(0);
    });

    it('a spell whose targets became illegal fizzles: no effect, straight to graveyard', () => {
        const stale = { ...mtgCard('bolt', 'obliterating_bolt'), counters: { controller: 'player_2', targets: 'ghost' } };
        let s = makeState({ activePlayerId: 'player_2', stack: [stale] });

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // all pass → fizzle

        expect(s.counters.health.player_1).toBe(20);
        expect(s.counters.health.player_2).toBe(20);
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
    });

    it('the phase never advances while the stack is occupied', () => {
        const pending = { ...mtgCard('bolt', 'lightning_strike'), counters: { controller: 'player_1', targets: 'player_2' } };
        let s = makeState({ stack: [pending] });

        // Two full pass rounds: the first resolves the bolt (no phase change),
        // the second — over an empty stack — finally advances the phase.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.turnState.phaseId).toBe('main1');

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.turnState.phaseId).toBe('combat_start');
    });
});
