// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('prowess (Monastery Swiftspear)', () => {
    it('a noncreature cast puts the trigger on the stack above the spell; buff lasts until cleanup', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('spear', 'monastery_swiftspear'), mtgCard('shk', 'shock')], player_2: [] },
        });

        // Cast and resolve the Swiftspear — its prowess trigger auto-registers.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'spear' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.effects!.some(e => e.kind === 'trigger' && e.key === 'prowess')).toBe(true);

        // Cast Shock (noncreature): prowess triggers ONTO THE STACK, above Shock.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        expect(s.fields.stack).toHaveLength(2);
        expect(s.fields.stack[1]!.types).toContain('ability'); // trigger sits on top — resolves first

        // Trigger resolves first (LIFO): +1/+1 before Shock even lands.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const spear = () => s.fields.battlefield.player_1!.find(c => c.id === 'spear')!;
        expect(calculatePower(s, spear())).toBe(2);
        expect(calculateToughness(s, spear())).toBe(3);
        // #12 client layer panel: the live +1/+1 is exposed with its source + delta.
        const rows = effectsOn(s, spear());
        const prowess = rows.find(r => r.sourceEntityId === 'monastery_swiftspear');
        expect(prowess).toBeDefined();
        expect(prowess!.power.delta).toBe(1);
        expect(prowess!.toughness.delta).toBe(1);
        expect(s.counters.health.player_2).toBe(20); // shock still pending

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock resolves
        expect(s.counters.health.player_2).toBe(18);

        // The buff is until-end-of-turn: gone after cleanup.
        s = passUntil(s, 'upkeep', 'player_2');
        expect(calculatePower(s, spear())).toBe(1);
        expect(calculateToughness(s, spear())).toBe(2);
    });
});
