// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('activated abilities on the stack (Spectral Sailor)', () => {
    const withSailor = () => makeState({
        floating: { player_1: 'UUUU', player_2: '' },
        deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
        battlefield: { player_1: [readyCreature('sailor', 'spectral_sailor')], player_2: [] },
    });

    it('activating {3}{U}: Draw a card puts a respondable ability on the stack, then draws', () => {
        let s = withSailor();
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sailor', abilityKey: 'draw' });
        expect(res.error).toBeUndefined();
        s = res.state;

        expect(s.counters.floating_mana.player_1).toBe('');   // 3U paid from UUUU
        expect(s.fields.stack).toHaveLength(1);                // the ability IS a stack object
        expect(s.fields.stack[0]!.types).toContain('ability');
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);  // nothing drawn yet — respondable

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;     // resolves

        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true); // drew
        expect(s.fields.stack).toHaveLength(0);
        // The ability object CEASED TO EXIST — deleted from the state tree
        // entirely (REMOVE_ENTITY), not parked in any zone.
        expect(findEntity(s, 'ability_spectral_sailor_draw_0')).toBeNull();
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);            // never a graveyard trip
    });

    it("an ability on the stack is not a spell — Spell Stutter can't counter it", () => {
        let s = withSailor();
        s.fields.hand.player_2 = [mtgCard('stutter', 'spell_stutter')];
        s.counters.floating_mana.player_2 = 'UU';

        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sailor', abilityKey: 'draw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // p2's response window
        const abilityId = s.fields.stack.find(c => c.types.includes('ability'))!.id;

        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'stutter', targets: [abilityId] }).error)
            .toMatch(/ability, not a spell/i);
    });
});
