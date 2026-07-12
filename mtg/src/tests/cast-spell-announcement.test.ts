// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('CAST_SPELL (announcement)', () => {
    const withBolt = () => makeState({
        activePlayerId: 'player_2',
        floating: { player_1: '', player_2: 'RR' },
        hand: { player_1: [], player_2: [mtgCard('bolt', 'obliterating_bolt')] },
        // Obliterating Bolt targets creatures/planeswalkers only (true text).
        battlefield: { player_1: [readyCreature('dummy', 'hired_claw')], player_2: [] },
    });

    it('pays the cost, persists targets + controller on the instance, and puts it on the stack', () => {
        const res = act(withBolt(), 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['dummy'] });
        expect(res.error).toBeUndefined();
        const s = res.state;

        expect(s.fields.stack).toHaveLength(1);
        expect(s.fields.stack[0]!.counters).toEqual({ controller: 'player_2', targets: 'dummy' });
        expect(s.counters.floating_mana.player_2).toBe(''); // 1R paid from RR
        expect(s.fields.hand.player_2).toHaveLength(0);
        expect(s.counters.consecutive_passes).toBe(0);      // casting resets passes
        expect(s.counters.priority).toBe('player_2');       // caster retains priority
        expect(s.counters.health.player_1).toBe(20);        // nothing resolved yet
        expect(s.turnState.phaseId).toBe('main1');
    });

    it('enforces cost, timing, priority, and target legality at announcement', () => {
        // Unpayable cost.
        const broke = makeState({ activePlayerId: 'player_2', floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'obliterating_bolt')] },
            battlefield: { player_1: [readyCreature('dummy', 'hired_claw')], player_2: [] } });
        expect(act(broke, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['dummy'] }).error).toMatch(/cannot pay/i);

        // Sorcery timing: not your turn (p2 holds priority on p1's turn).
        const offTurn = makeState({ activePlayerId: 'player_1', priority: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'obliterating_bolt')] } });
        expect(act(offTurn, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).error).toMatch(/your own turn/i);

        // Sorcery timing: not a main phase.
        const upkeep = makeState({ activePlayerId: 'player_2', phaseId: 'upkeep',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'obliterating_bolt')] } });
        expect(act(upkeep, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).error).toMatch(/main phase/i);

        // Sorcery timing: stack must be empty.
        const busy = makeState({ activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'obliterating_bolt')] },
            stack: [mtgCard('pending', 'obliterating_bolt')] });
        expect(act(busy, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).error).toMatch(/stack is empty/i);

        // Illegal target, rejected at cast time.
        expect(act(withBolt(), 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['ghost'] }).error).toMatch(/not a creature or planeswalker/i);

        // No priority.
        const noPrio = makeState({ activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'obliterating_bolt')] } });
        expect(act(noPrio, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).error).toMatch(/priority/i);
    });

    it('rejects casting a land (lands are played, not cast)', () => {
        const s = makeState({ hand: { player_1: [mtgCard('isl', 'island')], player_2: [] } });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'isl' }).error).toMatch(/not a castable spell/i);
    });

    it('PLAY_LAND is illegal while the stack is occupied', () => {
        const s = makeState({ hand: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            stack: [mtgCard('pending', 'obliterating_bolt')] });
        expect(act(s, 'PLAY_LAND', 'player_1', { cardId: 'isl' }).error).toMatch(/stack is empty/i);
    });
});
