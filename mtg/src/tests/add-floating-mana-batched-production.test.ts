// The floating-mana simultaneity footgun, closed. Mana production goes through
// `addFloatingMana` → the internal ADD_FLOATING_MANA action → a RELATIVE
// MODIFY_COUNTER 'add' (string concat). Two productions computed against ONE
// snapshot — sibling actions in one execute, OR two trigger handles gathered in
// one settle pass — must BOTH land. An absolute `set` of "snapshot pool + pips"
// would have clobbered: the second read the pre-first pool and overwrote it.
// See spec §4.1a (THE SIMULTANEITY LAW: cumulative math is a relative add).
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('addFloatingMana — batched production composes (footgun closed)', () => {
    it('two firebending triggers in ONE settle pass both land (no clobber)', () => {
        // Two Dragon tokens attacking: each firebending 4 handle fires in the
        // SAME DECLARE_ATTACKERS settle pass, each producing RRRR into both the
        // floating pool and the combat-persistent floor. Both must accumulate.
        let s = makeState({
            activePlayerId: 'player_1',
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('d1', 'dragon_token'), readyCreature('d2', 'dragon_token')], player_2: [] },
        });
        s = { ...s, effects: [
            { instanceId: 'fb1', sourceInstanceId: 'd1', sourceTemplateId: 'dragon_token', kind: 'trigger', key: 'firebend', order: 0 },
            { instanceId: 'fb2', sourceInstanceId: 'd2', sourceTemplateId: 'dragon_token', kind: 'trigger', key: 'firebend', order: 0 },
        ] } as MState;
        const res = declareAttackers(s, 'player_1', ['d1', 'd2']);
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        // Both productions landed: 2 × RRRR in each pool. An absolute-set clobber
        // would have left only 'RRRR'.
        expect(s.counters.floating_mana.player_1).toBe('RRRRRRRR');
        expect(s.counters.floating_mana_combat.player_1).toBe('RRRRRRRR');
    });
});
