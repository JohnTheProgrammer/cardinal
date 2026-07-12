// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('ACTIVATE_ABILITY enumeration — crew / tapCreatures cost is offered when payable', () => {
    // Regression (Shorikai "can't be crewed"): the ability enumerator attached
    // NO payment, so crew's bare offer failed the guard's costComponents check
    // and availableActions (which guard-filters) dropped it — the ability was
    // unreachable, not merely un-composable client-side. The enumerate now
    // attaches a REPRESENTATIVE tapCreatures payment (the ACTIVATE_ABILITY
    // sibling of enumCastShapes' representativePayment); the client re-picks
    // which creatures tap. Same class as the Tinker additional-cost gap.
    const crewOffers = (s: MState) => availableActions(mtgDsl, s, 'player_1').filter(a =>
        a.type === 'ACTIVATE_ABILITY'
        && (a.payload as Record<string, unknown>).sourceId === 'shori'
        && (a.payload as Record<string, unknown>).abilityKey === 'crew');

    it('Shorikai crew is offered — with a payable tapCreatures payment — when enough power is untapped', () => {
        const s = makeState({
            battlefield: { player_1: [
                mtgCard('shori', 'shorikai_genesis_engine'),
                mtgCard('grsl', 'griselbrand'), // power 7
                mtgCard('sheo', 'sheoldred'),   // power 4  → 11 ≥ Crew 8
            ], player_2: [] },
        });
        const crew = crewOffers(s);
        expect(crew.length).toBeGreaterThan(0);
        // every offer names a non-empty creature set, and each is submittable
        // as-is (the guard-filter already proved it, but assert end-to-end).
        expect(crew.every(o => {
            const tc = ((o.payload as Record<string, unknown>).payment as { tapCreatures?: unknown })?.tapCreatures;
            return Array.isArray(tc) && tc.length >= 1;
        })).toBe(true);
        for (const o of crew) expect(dispatch(mtgDsl, s, o).error).toBeUndefined();
    });

    it('Shorikai crew is NOT offered when untapped power is insufficient', () => {
        const s = makeState({
            battlefield: { player_1: [
                mtgCard('shori', 'shorikai_genesis_engine'),
                mtgCard('grsl', 'griselbrand'), // power 7 alone < Crew 8
            ], player_2: [] },
        });
        expect(crewOffers(s)).toHaveLength(0);
    });
});
