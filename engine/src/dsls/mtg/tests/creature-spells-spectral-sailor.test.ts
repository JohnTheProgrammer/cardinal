// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('creature spells (Spectral Sailor)', () => {
    it('resolves onto the battlefield — untapped, summoning-sick — not into the graveyard', () => {
        let s = makeState({ floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('sailor', 'spectral_sailor')], player_2: [] } });

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sailor' }).state;
        expect(s.fields.stack.map(c => c.id)).toEqual(['sailor']); // a creature spell IS a stack object

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // all pass → resolves

        const sailor = s.fields.battlefield.player_1!.find(c => c.id === 'sailor')!;
        expect(sailor).toBeDefined();
        expect(sailor.counters!.tapped).toBe(false);
        expect(sailor.counters!.summoningSickness).toBe(true);
        expect(s.fields.graveyard.player_1).toHaveLength(0); // permanent, not a graveyard trip
        expect(s.fields.stack).toHaveLength(0);
    });

    it('FLASH: enters the battlefield mid-exchange, in response to a spell on an opponent’s turn', () => {
        // p2's turn: p2 bolts p1; p1 responds by flashing in Spectral Sailor.
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'U', player_2: 'RR' },
            hand: { player_1: [mtgCard('sailor', 'spectral_sailor')], player_2: [mtgCard('bolt', 'lightning_strike')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // response window for p1

        const flashed = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sailor' }); // stack occupied, not p1's turn
        expect(flashed.error).toBeUndefined();
        s = flashed.state;
        expect(s.fields.stack.map(c => c.id)).toEqual(['bolt', 'sailor']);

        // Pass around: LIFO — the Sailor resolves (enters play) BEFORE the bolt.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sailor')).toBe(true);
        expect(s.counters.health.player_1).toBe(20); // bolt still pending below it

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.counters.health.player_1).toBe(17); // now the strike lands
        expect(s.fields.stack).toHaveLength(0);
    });

    it('a countered creature spell goes to the graveyard and never enters play', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UU', player_2: 'U' },
            hand: { player_1: [mtgCard('stutter', 'spell_stutter')], player_2: [mtgCard('sailor', 'spectral_sailor')] },
        });
        // p2 flashes its own Sailor (any timing), p1 counters it.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sailor' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'stutter', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // stutter resolves, demands {2}
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state; // p2 can't/won't pay

        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);          // never entered play
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
        expect(s.fields.stack).toHaveLength(0);
    });

    it('summoning sickness clears at the start of the controller’s next turn', () => {
        // p1's sick Sailor on the battlefield during p2's end step; pass through
        // cleanup into p1's untap.
        const sick = { ...mtgCard('sailor', 'spectral_sailor'), counters: { tapped: false, summoningSickness: true } };
        let s = makeState({ activePlayerId: 'player_2', phaseId: 'end',
            battlefield: { player_1: [sick], player_2: [] } });

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // end → cleanup → p1's untap → upkeep

        expect(s.turnState.activePlayerId).toBe('player_1');
        expect(s.fields.battlefield.player_1![0]!.counters!.summoningSickness).toBe(false);
    });
});
