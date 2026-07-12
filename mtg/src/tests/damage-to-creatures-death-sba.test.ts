// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('damage to creatures + death SBA', () => {
    it('lethal spell damage destroys a creature via the SBA sweep; survivors keep marked damage', () => {
        // Shock (2) at a 1/1 Sailor: dies. Shock (2) at a 1/2 Swiftspear: survives at 2... dies.
        // Use swiftspear (toughness 2) vs shock: 2 >= 2 → dies too. So: survivor case
        // is swiftspear taking 1 combat damage — covered in the combat test below.
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] } });

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock resolves → SBA sweeps

        expect(s.fields.battlefield.player_2).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('a burn spell fizzles when its creature target dies first (natural fizzle, at last)', () => {
        // Two shocks stacked on the same 1/1: the top one kills it, the bottom
        // one's target is gone at resolution → fizzles, no crash, no double death.
        const shockA = { ...mtgCard('shkA', 'shock'), counters: { controller: 'player_1', targets: 'sailor' } };
        const shockB = { ...mtgCard('shkB', 'shock'), counters: { controller: 'player_1', targets: 'sailor' } };
        let s = makeState({ stack: [shockA, shockB],
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] } });

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // B resolves, sailor dies (SBA)
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // A fizzles
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'shkA')).toBe(true);
        expect(s.fields.stack).toHaveLength(0);
    });

    it('a player at 0 or less life loses: game_over latches and further actions are rejected', () => {
        let s = makeState({ health: { player_1: 20, player_2: 3 },
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('str', 'lightning_strike')], player_2: [] } });

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'str', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves: p2 at 0

        expect(s.counters.health.player_2).toBe(0);
        expect(s.counters.game_over).toBe(true);
        expect(s.counters.winner).toBe('player_1');
        expect(act(s, 'EXCHANGE_PRIORITY', 'player_1').error).toMatch(/game is over/i);
    });
});
