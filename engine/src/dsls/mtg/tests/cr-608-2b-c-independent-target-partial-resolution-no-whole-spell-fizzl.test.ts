// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('CR 608.2b/c — independent-target partial resolution (no whole-spell fizzle)', () => {
    const artifact = (id: string, template: string) => ({ ...mtgCard(id, template), counters: { tapped: false } }) as MtgCardInstance;
    const creature = (id: string, template: string) => ({ ...mtgCard(id, template), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
    // Simulate a target leaving in response, between cast and resolution.
    const removeFromBattlefield = (s: MState, pid: string, id: string): MState =>
        ({ ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield, [pid]: s.fields.battlefield[pid]!.filter(c => c.id !== id) } } });

    it('Force of Vigor: a target that left before resolution is skipped, the survivor is still destroyed (not a whole fizzle)', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' }, // {2}{G}{G}
            hand: { player_1: [mtgCard('fov', 'force_of_vigor')], player_2: [] },
            battlefield: { player_1: [], player_2: [artifact('art1', 'sol_ring'), artifact('art2', 'sol_ring')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['art1', 'art2'] }).state;
        s = removeFromBattlefield(s, 'player_2', 'art1'); // art1 leaves in response
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Force of Vigor resolves

        // art2 (still legal) IS destroyed — the dead art1 didn't spare it.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'art2')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'art2')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fov')).toBe(true);
    });

    it('Force of Vigor: when BOTH targets are gone, the spell fizzles (all targets illegal)', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('fov', 'force_of_vigor')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('mine', 'sol_ring'), counters: { tapped: false } }], player_2: [artifact('art1', 'sol_ring'), artifact('art2', 'sol_ring')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['art1', 'art2'] }).state;
        s = removeFromBattlefield(s, 'player_2', 'art1');
        s = removeFromBattlefield(s, 'player_2', 'art2');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fov')).toBe(true); // fizzled to the graveyard
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mine')).toBe(true); // no stray destruction
    });

    it('Pyrokinesis (divided damage): a dead target loses only ITS portion; the survivor takes exactly its share', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRR', player_2: '' }, // {4}{R}{R}
            hand: { player_1: [mtgCard('pyro', 'pyrokinesis')], player_2: [] },
            battlefield: { player_1: [], player_2: [creature('c1', 'grizzly_bears'), creature('c2', 'grizzly_bears')] },
        });
        // Divide 4 as 3 to c1 and 1 to c2.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pyro', targets: ['c1', 'c2'], division: { c1: 3, c2: 1 } }).state;
        s = removeFromBattlefield(s, 'player_2', 'c1'); // c1 leaves — its 3 is LOST, not redirected
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Pyrokinesis resolves

        const c2 = s.fields.battlefield.player_2!.find(c => c.id === 'c2');
        expect(c2?.counters?.damage).toBe(1); // exactly its 1 — c1's 3 was not redirected onto it
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'pyro')).toBe(true);
    });
});
