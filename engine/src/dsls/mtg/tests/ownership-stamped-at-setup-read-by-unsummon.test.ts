// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('ownership (stamped at setup, read by Unsummon)', () => {
    it('every dealt card carries its owner', () => {
        const s = newGame();
        expect(s.fields.hand.player_1!.every(c => c.owner === 'player_1')).toBe(true);
        expect(s.fields.deck.player_2!.every(c => c.owner === 'player_2')).toBe(true);
    });

    it("Unsummon returns a creature to its OWNER's hand, and a re-cast enters fresh", () => {
        // p2 owns and controls a damaged, attacking-marked Sailor; p1 bounces it.
        const sailor = { ...mtgCard('sailor', 'spectral_sailor'), owner: 'player_2',
            counters: { tapped: true, summoningSickness: false, damage: 0, attacking: true, blocking: '', blocked: false } };
        let s = makeState({
            floating: { player_1: 'U', player_2: 'U' },
            hand: { player_1: [mtgCard('uns', 'unsummon')], player_2: [] },
            battlefield: { player_1: [], player_2: [sailor] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'uns', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves

        expect(s.fields.hand.player_2!.some(c => c.id === 'sailor')).toBe(true); // owner's hand
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);

        // Re-cast (flash): enters untapped, sick, unmarked — stale counters cleared.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass priority to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sailor' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const back = s.fields.battlefield.player_2!.find(c => c.id === 'sailor')!;
        expect(back.counters!.tapped).toBe(false);
        expect(back.counters!.summoningSickness).toBe(true);
        expect(back.counters!.attacking).toBe(false);
    });
});
