// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('CAST_SPELL enumeration — non-mana additional costs', () => {
    // Regression: enumCastShapes built representative payments only for
    // alternateCosts, never additionalCost, so a spell whose ADDITIONAL cost is
    // non-mana (Tinker's "sacrifice an artifact") was offered only as
    // {cardId, targets:[]} with no payment.sacrifice — the guard then rejected
    // every shape and the spell was silently uncastable even with a legal
    // artifact in play. Systemic across sacrifice / exileFromGraveyard costs.
    it('Tinker is offered WITH its sacrifice payment when an artifact is in play', () => {
        const withArtifact = makeState({
            floating: { player_1: 'UUU', player_2: '' }, // pre-float {2}{U}
            hand: { player_1: [mtgCard('tink', 'tinker')], player_2: [] },
            battlefield: { player_1: [mtgCard('mox', 'mox_pearl')], player_2: [] },
        });
        const offers = availableActions(mtgDsl, withArtifact, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && a.payload?.cardId === 'tink');
        expect(offers.length).toBeGreaterThan(0);
        expect(offers.every(o => {
            const sac = (o.payload!.payment as { sacrifice?: unknown } | undefined)?.sacrifice;
            return Array.isArray(sac) && sac.length === 1 && sac[0] === 'mox';
        })).toBe(true);
    });

    it('Tinker is NOT offered when there is no artifact to sacrifice', () => {
        const noArtifact = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('tink', 'tinker')], player_2: [] },
        });
        expect(availableActions(mtgDsl, noArtifact, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && a.payload?.cardId === 'tink')).toHaveLength(0);
    });

    // Graveyard casts whose non-mana cost is SYNTHESIZED in computeCastCost
    // (not an alternateCosts entry) must still be ENUMERATED, or they're legal
    // by direct dispatch yet invisible to every client. graveyardCastMethods
    // reconstructs the component and prices it through representativePayment.
    it('Underworld Breach: a graveyard nonland is OFFERED with method:breach + a representative exile-three payment', () => {
        const s = makeState({
            floating: { player_1: 'RR', player_2: '' }, // bolt = {R}
            battlefield: { player_1: [mtgCard('brc', 'underworld_breach')], player_2: [] },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt'),
                ...Array.from({ length: 3 }, (_, i) => mtgCard(`gy${i}`, 'island'))], player_2: [] },
        });
        const offers = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && a.payload?.cardId === 'bolt' && a.payload?.method === 'breach');
        expect(offers.length).toBeGreaterThan(0);
        expect(offers.every(o => {
            const ex = (o.payload!.payment as { exileFromGraveyard?: unknown })?.exileFromGraveyard;
            return Array.isArray(ex) && ex.length === 3 && !(ex as string[]).includes('bolt');
        })).toBe(true);
        // With only 2 OTHER graveyard cards, breach can't be paid → not offered.
        const short = makeState({
            floating: { player_1: 'RR', player_2: '' },
            battlefield: { player_1: [mtgCard('brc', 'underworld_breach')], player_2: [] },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt'), mtgCard('g0', 'island'), mtgCard('g1', 'island')], player_2: [] },
        });
        expect(availableActions(mtgDsl, short, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && a.payload?.cardId === 'bolt' && a.payload?.method === 'breach')).toHaveLength(0);
    });

    it('Retrace: a graveyard instant is OFFERED with method:retrace + a discard-a-land payment while the emblem permission is live', () => {
        const base = makeState({
            floating: { player_1: 'R', player_2: '' }, // shock = {R}
            hand: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
        });
        const withEmblem = { ...base, effects: [{
            instanceId: 'wemblem', sourceInstanceId: 'wemblem', sourceTemplateId: 'wrenn_and_six',
            kind: 'permission', key: 'retrace', order: 0, targetId: 'player_1', counters: {},
        }] } as MState;
        const offers = availableActions(mtgDsl, withEmblem, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && a.payload?.cardId === 'shk' && a.payload?.method === 'retrace');
        expect(offers.length).toBeGreaterThan(0);
        expect(offers.every(o => (o.payload!.payment as { discard?: string[] })?.discard?.[0] === 'isl')).toBe(true);
        // No land in hand → the discard can't be paid → no retrace offer.
        const noLand = { ...withEmblem, fields: { ...withEmblem.fields, hand: { player_1: [], player_2: [] } } } as MState;
        expect(availableActions(mtgDsl, noLand, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && a.payload?.cardId === 'shk' && a.payload?.method === 'retrace')).toHaveLength(0);
    });
});
