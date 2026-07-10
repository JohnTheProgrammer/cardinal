// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Jaya — loyalty machinery', () => {
    const withJaya = () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('jaya', 'jaya_fiery_negotiator')], player_2: [] },
            deck: { player_1: [mtgCard('imp1', 'shock'), mtgCard('imp2', 'mountain'), mtgCard('d3', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'jaya' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        return s;
    };
    const jaya = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'jaya')!;

    it('enters with printed loyalty; +1 pays UP FRONT, mints a prowess Monk, and latches the turn', () => {
        let s = withJaya();
        expect(jaya(s).counters!.loyalty).toBe(4);

        const plus = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'make_monk' });
        expect(plus.error).toBeUndefined();
        s = plus.state;
        expect(jaya(s).counters!.loyalty).toBe(5); // paid at activation
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'monk_token')).toBe(true);

        // ONE loyalty ability per permanent per turn — the shared latch.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'impulse_two' }).error)
            .toMatch(/already activated a loyalty ability/i);
    });

    it('minus abilities demand the loyalty to pay them, and follow sorcery timing', () => {
        const s = withJaya(); // loyalty 4
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'emblem' }).error)
            .toMatch(/insufficient loyalty/i); // −8 from 4
        // Sorcery timing: not on the opponent's turn.
        const offTurn = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            battlefield: { player_1: [{ ...mtgCard('jaya', 'jaya_fiery_negotiator'), counters: { loyalty: 4, activations_loyalty: 0 } }], player_2: [] },
        });
        expect(act(offTurn, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'make_monk' }).error)
            .toMatch(/own turn/i);
    });

    it('−1 exiles two, the pick gains a same-turn play permission (the impulse machinery)', () => {
        let s = withJaya();
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'impulse_two' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → two exiled + pick choice
        expect(jaya(s).counters!.loyalty).toBe(3);
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['imp1', 'imp2']);
        expect(s.fields.pending_choices).toHaveLength(1);

        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { play: 'imp2' } }).state; // the Mountain
        const played = act(s, 'PLAY_LAND', 'player_1', { cardId: 'imp2' });
        expect(played.error).toBeUndefined();
        expect(played.state.fields.battlefield.player_1!.some(c => c.id === 'imp2')).toBe(true);
        // The unchosen card is marooned in exile with no permission.
        expect(act(played.state, 'CAST_SPELL', 'player_1', { cardId: 'imp1', targets: ['player_2'] }).error)
            .toBeDefined();
    });
});
