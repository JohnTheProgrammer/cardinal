// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('CAST_SPELL enumeration — evoke is offered with a payable pitch/mana cost', () => {
    // Sibling guard to the CHANNEL_CARD block. Evoke is an alternateCost cast
    // METHOD routed through enumCastShapes, which must offer a
    // { method: 'evoke', payment } shape whenever the alternate cost is payable:
    // a PITCH cost (exileFromHand) needs representativePayment to name the card
    // being exiled (the Tinker-class gap), a MANA evoke just needs the mana.
    // If either regresses, evoke silently disappears from the client — which
    // only surfaces what it is offered — exactly like the channel bug. Audited
    // and found sound (2026-07); this locks it. Data-driven over the pool so a
    // new evoke card is covered for free.
    const evokeCards = Object.entries(mtgDsl.cards ?? {})
        .filter(([, def]) => (def as MtgCardDef).alternateCosts?.evoke !== undefined)
        .map(([id]) => id);

    // One card of every color as pitch fodder (satisfies any single-colour pitch
    // requirement), plus a deep pool that covers every mana-evoke cost.
    const fodder = (): MtgCardInstance[] => [
        mtgCard('f_w', 'doomed_traveler'), mtgCard('f_u', 'spectral_sailor'),
        mtgCard('f_r', 'shock'), mtgCard('f_b', 'dark_ritual'), mtgCard('f_g', 'birds_of_paradise'),
    ];

    it('the pool actually contains the known evoke cards (guards the guard)', () => {
        expect(evokeCards).toEqual(expect.arrayContaining(
            ['solitude', 'subtlety', 'fury', 'grief', 'endurance', 'vibrance', 'wistfulness']
        ));
    });

    it.each(evokeCards)('%s is offered its evoke method with a complete payment', (templateId) => {
        const s = makeState({
            floating: { player_1: 'WWWWWUUUUURRRRRBBBBBGGGGG', player_2: '' },
            hand: { player_1: [mtgCard('ev', templateId), ...fodder()], player_2: [] },
        });
        const evokeOffers = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'CAST_SPELL'
                && a.payload?.cardId === 'ev'
                && (a.payload as Record<string, unknown>).method === 'evoke');
        expect(evokeOffers.length).toBeGreaterThan(0);
        // A pitch-evoke offer must name the exiled card, or the guard rejects it
        // and the surfaced offer is a dead end (mana-evoke carries no such field).
        const cost = (mtgDsl.cards![templateId] as MtgCardDef).alternateCosts!.evoke!.cost as Record<string, unknown>;
        if (cost.exileFromHand !== undefined) {
            expect(evokeOffers.every(o => {
                const ex = ((o.payload as Record<string, unknown>).payment as { exileFromHand?: unknown })?.exileFromHand;
                return Array.isArray(ex) && ex.length >= 1;
            })).toBe(true);
        }
    });
});
