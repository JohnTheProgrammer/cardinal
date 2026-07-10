// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

// Kaito's 0 ability = surveil 2 (shared surveil_bin partition) + a "then draw"
// rider. These focus on the surveil arms (bin vs keep) and the post-surveil
// ordering of the draw; the wave-10 combat file covers the broader planeswalker.
describe('Kaito, Bane of Nightmares — 0: surveil 2 (surveil_bin) then draw', () => {
    const kaitoCard = (loyalty = 4) =>
        ({ ...mtgCard('kaito', 'kaito_bane_of_nightmares'), counters: { loyalty } }) as MtgCardInstance;
    const resolveStack = (s: MState): MState => {
        for (let i = 0; i < 8 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
            s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
        }
        return s;
    };
    /** Kaito on the battlefield activates 0; the surveil choice pends. `lifeLost`
     *  seeds life_lost_this_turn so the draw count is deterministic. */
    function withPendingSurveil(lifeLost: Record<string, number>) {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'main1',
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'forest'), mtgCard('d3', 'mountain')], player_2: [] },
            battlefield: { player_1: [kaitoCard(4)], player_2: [] } });
        s = { ...s, counters: { ...s.counters, life_lost_this_turn: lifeLost } } as MState;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kaito', abilityKey: 'surveil_draw' }).state;
        s = resolveStack(s); // ability resolves → posts the surveil choice
        expect(s.fields.pending_choices.find(c => c.entityId === 'kaito_bane_of_nightmares_surveil')).toBeDefined();
        return s;
    }

    it('top-to-graveyard: bin both looked-at cards, then draw reads the post-surveil top', () => {
        let s = withPendingSurveil({ player_1: 0, player_2: 3 }); // one opponent lost life → draw 1
        const top2 = s.fields.deck.player_1!.slice(0, 2).map(c => c.id); // d1, d2
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { bin: top2, top: [] } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']); // binned
        expect(handIds(s, 'player_1')).toEqual(['d3']); // draw took the survivor now on top
    });

    it('top-stays: keep both on top in a chosen order, then draw the new top card', () => {
        let s = withPendingSurveil({ player_1: 0, player_2: 3 }); // draw 1
        // Reorder so d2 ends topmost (top[0] is topmost); the draw takes d2.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { bin: [], top: ['d2', 'd1'] } }).state;
        expect(s.fields.graveyard.player_1!).toHaveLength(0); // nothing binned
        expect(handIds(s, 'player_1')).toEqual(['d2']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['d1', 'd3']); // d1 back under d2's old slot
    });

    it('no opponent lost life: surveil still happens, but the draw rider is empty', () => {
        let s = withPendingSurveil({ player_1: 0, player_2: 0 }); // draw 0
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { bin: ['d1'], top: ['d2'] } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['d1']); // surveil resolved
        expect(handIds(s, 'player_1')).toEqual([]); // no draw
    });
});
