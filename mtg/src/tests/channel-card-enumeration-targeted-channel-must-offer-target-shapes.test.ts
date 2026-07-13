// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('CHANNEL_CARD enumeration — targeted channel must offer target shapes', () => {
    // Regression + systemic guard. A TARGETED special action must enumerate one
    // offer PER LEGAL TARGET, exactly like CAST_SPELL / ACTIVATE_ABILITY /
    // CAST_PREPARED_SPELL. CHANNEL_CARD used to emit only a bare {targets: []},
    // so the client — which builds its target picker solely from the offered
    // shapes — had no legal target to aim at, and EVERY targeted channel card
    // (Otawara, Boseiju, Harvester of Misery) silently fell back to its land/
    // hand play and was unreachable via channel. This is data-driven over the
    // whole pool so a future targeted-channel card, or any regression in the
    // CHANNEL_CARD enumerator, trips the same wire.
    const targetedChannelCards = Object.entries(mtgDsl.cards ?? {})
        .filter(([, def]) => typeof (def as MtgCardDef).channel?.validateTargets === 'function')
        .map(([id]) => id);

    // Battlefield stocked so every targeted channel in the pool has ≥1 legal
    // target: a creature (Otawara / Harvester), an artifact (Boseiju / Otawara),
    // AND an ATTACKING creature (Eiganjo — combat-conditional targets).
    // Targets sit on the OPPONENT's side — Boseiju only hits permanents an
    // opponent controls, and the others impose no controller restriction.
    const targetsInPlay = () => ({
        player_1: [] as MtgCardInstance[],
        player_2: [
            mtgCard('t_creature', 'spectral_sailor'),
            mtgCard('t_artifact', 'mox_pearl'),
            { ...mtgCard('t_attacker', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0, attacking: true } } as MtgCardInstance,
        ],
    });
    // Generous pool so the guard's channel-cost payability check never gates the
    // offer (we are asserting target expansion, not affordability).
    const bigPool = 'WWWWWWUUUUUUBBBBBBRRRRRRGGGGGG';

    it('the pool actually contains the known targeted channel cards (guards the guard)', () => {
        expect(targetedChannelCards).toEqual(expect.arrayContaining(
            ['otawara_soaring_city', 'boseiju_who_endures', 'harvester_of_misery']
        ));
    });

    it.each(targetedChannelCards)(
        '%s is offered CHANNEL_CARD shapes that each carry a target',
        (templateId) => {
            const s = makeState({
                floating: { player_1: bigPool, player_2: '' },
                hand: { player_1: [mtgCard('chan', templateId)], player_2: [] },
                battlefield: targetsInPlay(),
            });
            const offers = availableActions(mtgDsl, s, 'player_1')
                .filter(a => a.type === 'CHANNEL_CARD' && a.payload?.cardId === 'chan');
            // At least one target-bearing offer survives the guard (submittable),
            // and no surfaced offer is the old bare {targets: []} dead end.
            expect(offers.length).toBeGreaterThan(0);
            expect(offers.every(o => (o.payload!.targets as string[]).length > 0)).toBe(true);
        }
    );
});
