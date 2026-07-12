// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Haughty Djinn — CDA power and the spell discount', () => {
    const withDjinn = () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('hd', 'haughty_djinn'), mtgCard('o1', 'opt'), mtgCard('st', 'spell_stutter')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock'), mtgCard('g2', 'opt'), mtgCard('g3', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hd' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        return s;
    };

    it('power equals instants+sorceries in YOUR graveyard (lands don\'t count)', () => {
        const s = withDjinn();
        const djinn = s.fields.battlefield.player_1!.find(c => c.id === 'hd')!;
        expect(calculatePower(s, djinn)).toBe(2);      // shock + opt; the island is not a spell
        expect(calculateToughness(s, djinn)).toBe(4);
    });

    it('your instants cost {1} less — Opt becomes free, but colored pips are a floor', () => {
        let s = withDjinn();
        expect(s.counters.floating_mana.player_1).toBe(''); // UUU all spent on the Djinn
        const opt = s.fields.hand.player_1!.find(c => c.id === 'o1')!;
        expect(castingCost(s, opt, 'player_1')).toBe('U');  // {U} is colored-only: nothing to shave
        // Opt is {U}: colored only, so the discount does NOTHING — the floor rule.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'o1' }).error).toMatch(/cannot pay/i);
        // Spell Stutter is {1}{U}: the {1} is shaved → castable from a single U.
        const stutter = s.fields.hand.player_1!.find(c => c.id === 'st')!;
        expect(castingCost(s, stutter, 'player_1')).toBe('U');
        // The discount does not apply to the OPPONENT's spells.
        expect(castingCost(s, stutter, 'player_2')).toBe('1U');
    });
});
