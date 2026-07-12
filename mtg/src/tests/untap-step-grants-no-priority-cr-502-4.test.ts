// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('untap step grants no priority (CR 502.4)', () => {
    // Regression: untap.onEnter never routed through manaStep.onEnter, so it
    // never set `priority` — the counter stayed STALE from last turn's end step
    // (= the now-NON-active player), and the priority-gated guards (which only
    // check `priority === pid`) let that player CAST/ACTIVATE during the
    // opponent's untap. The fix parks `priority` to null on untap entry.

    it('parks priority to null on entry, alongside the other untap resets (batched)', () => {
        // A "busy" untap: BOTH players carry per-turn counters to reset and the
        // active player has a tapped permanent to untap — the priority park must
        // survive amid that batch of sibling writes, not be dropped/collided.
        const busy = makeState({
            activePlayerId: 'player_1',
            phaseId: 'untap',
            priority: 'player_2', // STALE: last turn player_2 was active
            battlefield: {
                player_1: [{ ...mtgCard('mtn', 'mountain'), counters: { tapped: true } }],
                player_2: [],
            },
        });
        busy.counters.life_lost_this_turn = { player_1: 3, player_2: 2 };
        busy.counters.spells_cast_this_turn = { player_1: 1, player_2: 4 };
        const actions = mtgDsl.phases!.untap!.onEnter!(busy);
        const parks = actions.filter(a => a.type === 'MODIFY_COUNTER'
            && (a.payload as { counterId?: string }).counterId === 'priority');
        expect(parks).toHaveLength(1);
        expect((parks[0]!.payload as { operation?: string; value?: unknown }).operation).toBe('set');
        expect((parks[0]!.payload as { value?: unknown }).value).toBeNull();
        // And it did untap the active player's tapped land (the batch ran).
        expect(actions.some(a => a.type === 'MODIFY_ENTITY_COUNTER'
            && (a.payload as { counterKey?: string }).counterKey === 'tapped')).toBe(true);
    });

    /** An untap state as it rests AFTER onEnter parked priority (== "no player
     *  holds priority"). player_1 is active; player_2 is the opponent. */
    const untapNoPriority = () => {
        const s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'untap',
            hand: { player_1: [], player_2: [mtgCard('bolt', 'obliterating_bolt')] },
            battlefield: {
                player_1: [],
                player_2: [mtgCard('sailor', 'spectral_sailor'), mtgCard('mtn', 'mountain')],
            },
        });
        return { ...s, counters: { ...s.counters, priority: null } } as MState;
    };

    it('rejects every priority-gated action from the non-active player during untap (batched: 3 action types, one root cause)', () => {
        const s = untapNoPriority();
        // One systemic gap (null/stale priority) surfaces across all three
        // priority-gated action families — assert each is rejected.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'sailor', abilityKey: 'draw' }).error)
            .toMatch(/priority/i);
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: [] }).error)
            .toMatch(/priority/i);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'mtn' }).error)
            .toMatch(/priority/i);
    });

    it('control: the SAME untap board is actionable once a player actually holds priority (proves the park is the gate)', () => {
        // If instead priority were held (as it legitimately is in a real
        // priority step), tapping one's own land succeeds — so it is the
        // null park, not some other restriction, that closes untap.
        const held = (() => {
            const s = untapNoPriority();
            return { ...s, counters: { ...s.counters, priority: 'player_2' } } as MState;
        })();
        expect(act(held, 'ACTIVATE_MANA_ABILITY', 'player_2', { cardId: 'mtn' }).error).toBeUndefined();
    });
});
