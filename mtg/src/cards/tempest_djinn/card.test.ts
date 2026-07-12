// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Tempest Djinn — a printed static ability through the modifier fold', () => {
    it('grows with your basic Islands and its effect dies with it', () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('djinn', 'tempest_djinn'), mtgCard('i4', 'island')],
                    player_2: [mtgCard('ob', 'obliterating_bolt')] },
            battlefield: { player_1: [
                { ...mtgCard('i1', 'island'), counters: { tapped: false } },
                { ...mtgCard('i2', 'island'), counters: { tapped: false } },
                { ...mtgCard('i3', 'island'), counters: { tapped: false } },
            ], player_2: [
                { ...mtgCard('m1', 'mountain'), counters: { tapped: false } },
                { ...mtgCard('m2', 'mountain'), counters: { tapped: false } },
            ] },
            // The walk to p2's main crosses a draw step — libraries required
            // or the decking rule ends the game (CR 704.5c).
            deck: { player_1: [mtgCard('lib1', 'island')], player_2: [mtgCard('lib2', 'mountain')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'djinn' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves

        const djinn = () => s.fields.battlefield.player_1!.find(c => c.id === 'djinn')!;
        expect(calculatePower(s, djinn())).toBe(3);      // 0 + three basic Islands
        expect(calculateToughness(s, djinn())).toBe(4);  // toughness untouched

        // A fourth Island arrives → the fold sees it immediately (no re-registration).
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'i4' }).state;
        expect(calculatePower(s, djinn())).toBe(4);

        // The Djinn dies → its static effect is swept by the liveness zones.
        // (Sorcery timing: bolt is cast in p2's own main phase; pools empty
        // between steps, so p2 taps its Mountains in-phase.)
        s = passUntil(s, 'main1', 'player_2');
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'm1' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'm2' }).state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'ob', targets: ['djinn'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // 4 damage ≥ 4 toughness
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'djinn')).toBe(false);
        expect((s.effects ?? []).some(e => e.key === 'island_boost')).toBe(false);
    });
});
