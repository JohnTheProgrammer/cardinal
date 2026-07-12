// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('ACTIVATE_ABILITY enumeration — sacrifice / exileFromGraveyard costs are offered when payable', () => {
    // Same guard-filter class as crew, across the other chosen-id ability cost
    // kinds: the enumerate now attaches a representative payment built by probing
    // the real payment validator, so the offer survives. Covers count-1
    // (sacrifice) and count>1 (exile THREE) representatives; the client re-picks.
    const abilOffers = (s: MState, src: string, key: string) =>
        availableActions(mtgDsl, s, 'player_1').filter(a =>
            a.type === 'ACTIVATE_ABILITY'
            && (a.payload as Record<string, unknown>).sourceId === src
            && (a.payload as Record<string, unknown>).abilityKey === key);

    it('Goblin Bombardment (Sacrifice a creature) is offered with a sacrifice payment naming a legal creature', () => {
        const s = makeState({
            battlefield: { player_1: [mtgCard('gb', 'goblin_bombardment'), mtgCard('sheo', 'sheoldred')], player_2: [] },
        });
        const bombard = abilOffers(s, 'gb', 'bombard');
        expect(bombard.length).toBeGreaterThan(0);
        // the enchantment itself is not a creature, so the only legal sacrifice is Sheoldred
        expect(bombard.every(o => {
            const sac = ((o.payload as Record<string, unknown>).payment as { sacrifice?: unknown })?.sacrifice;
            return Array.isArray(sac) && sac.length === 1 && sac[0] === 'sheo';
        })).toBe(true);
        for (const o of bombard) expect(dispatch(mtgDsl, s, o).error).toBeUndefined();
    });

    it('Goblin Bombardment is NOT offered with no creature to sacrifice', () => {
        const s = makeState({ battlefield: { player_1: [mtgCard('gb', 'goblin_bombardment')], player_2: [] } });
        expect(abilOffers(s, 'gb', 'bombard')).toHaveLength(0);
    });

    it('Psychic Frog "slip" (exile THREE from your graveyard) is offered — the count>1 representative', () => {
        const s = makeState({
            battlefield: { player_1: [mtgCard('frog', 'psychic_frog')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock'), mtgCard('g2', 'dark_ritual'), mtgCard('g3', 'griselbrand')], player_2: [] },
        });
        const slip = abilOffers(s, 'frog', 'slip');
        expect(slip.length).toBeGreaterThan(0);
        expect(slip.every(o => {
            const ex = ((o.payload as Record<string, unknown>).payment as { exileFromGraveyard?: unknown })?.exileFromGraveyard;
            return Array.isArray(ex) && ex.length === 3;
        })).toBe(true);
        for (const o of slip) expect(dispatch(mtgDsl, s, o).error).toBeUndefined();
    });

    it('Psychic Frog "slip" is NOT offered with only two cards in the graveyard', () => {
        const s = makeState({
            battlefield: { player_1: [mtgCard('frog', 'psychic_frog')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock'), mtgCard('g2', 'dark_ritual')], player_2: [] },
        });
        expect(abilOffers(s, 'frog', 'slip')).toHaveLength(0);
    });
});
