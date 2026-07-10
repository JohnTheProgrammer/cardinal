import { dispatch } from '../engine/index.js';
import { sweepEffects, fireTriggers } from '../dsls/shared.js';
import { hearthstoneDsl, HSCounters, HSFields, HSCardDef, HSEntityDef, HSCardInstance } from '../dsls/hearthstone/index.js';
import { GameState, Effect } from '../engine/types.js';

// Universal DSL / shared-pattern tests (dsls/shared.ts). These exercise the
// game-agnostic effect machinery; Hearthstone is used only as a concrete fixture.

type HState = GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>;

function makeState(opts: {
    seed: string;
    mana?: Record<string, number>;
    health?: Record<string, number>;
    hand?: Record<string, HSCardInstance[]>;
    battlefield?: Record<string, HSCardInstance[]>;
}): HState {
    return {
        players: ['player_1', 'player_2'],
        counters: {
            health: opts.health ?? { player_1: 30, player_2: 30 },
            armor: { player_1: 0, player_2: 0 },
            mana: opts.mana ?? { player_1: 10, player_2: 10 },
            max_mana: { player_1: 10, player_2: 10 },
            fatigue: { player_1: 0, player_2: 0 },
            active_player: 'player_1',
            end_turn_requested: false,
            game_over: false,
            winner: '',
            hero_power: { player_1: '', player_2: '' },
            hero_power_used: { player_1: false, player_2: false },
            hero_attacks_this_turn: { player_1: 0, player_2: 0 },
            hero_frozen: { player_1: false, player_2: false },
            hero_frozen_this_turn: { player_1: false, player_2: false },
            entity_seq: 0,
        },
        fields: {
            deck: { player_1: [], player_2: [] },
            hand: opts.hand ?? { player_1: [], player_2: [] },
            battlefield: opts.battlefield ?? { player_1: [], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
            removed: { player_1: [], player_2: [] },
            weapon: { player_1: [], player_2: [] },
            hero_power: { player_1: [], player_2: [] },
            secret_zone: { player_1: [], player_2: [] },
            hero: {
                player_1: [{ id: 'hero_player_1', entityId: 'hero', name: 'Hero player_1' }],
                player_2: [{ id: 'hero_player_2', entityId: 'hero', name: 'Hero player_2' }],
            },
            pending_choices: [],
        },
        turnState: {
            activePlayerId: 'player_1',
            turnId: 'standard_turn',
            phaseId: 'main',
            turnNumber: 1,
            playerTurnCounts: { player_1: 0, player_2: 0 },
        },
        effects: [],
        seed: opts.seed,
        nonce: 0,
    };
}

/** A minion instance on the battlefield, with runtime counters initialised. */
function boardMinion(id: string, entityId: string, damageTaken = 0): HSCardInstance {
    const def = hearthstoneDsl.cards![entityId]!;
    return {
        id, entityId, name: def.name, cost: def.cost, type: def.type,
        baseHealth: def.baseHealth!, baseAttack: def.baseAttack!,
        counters: { damageTaken, attacksThisTurn: 0, summoningSickness: false },
    };
}

// ─── Effect sweep (DSL pattern via onStateSettled) ───────────────────────────────

describe('effect sweep', () => {
    const buff = (instanceId: string, targetId: string): Effect => ({
        instanceId,
        sourceInstanceId: 'src',
        sourceTemplateId: 'blessing_of_might',
        kind: 'modifier',
        key: 'blessing_of_might_buff',
        order: 20,
        targetId,
    });

    it('removes a modifier whose target has left play, keeping live ones', () => {
        const state: HState = {
            ...makeState({
                seed: 'sweep',
                battlefield: { player_1: [boardMinion('m1', 'wisp')], player_2: [] },
            }),
            effects: [buff('mod_live', 'm1'), buff('mod_dangling', 'ghost')],
        };

        const actions = sweepEffects(hearthstoneDsl, state);
        expect(actions).toEqual([{ type: 'REMOVE_EFFECT', payload: { instanceId: 'mod_dangling' } }]);
    });

    it('drops a dangling modifier end-to-end through dispatch (onStateSettled)', () => {
        const state: HState = {
            ...makeState({
                seed: 'sweep-e2e',
                battlefield: { player_1: [boardMinion('m1', 'wisp')], player_2: [] },
            }),
            effects: [buff('mod_live', 'm1'), buff('mod_dangling', 'ghost')],
        };

        const res = dispatch(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });
        expect(res.error).toBeUndefined();
        expect(res.state.effects!.map(e => e.instanceId)).toEqual(['mod_live']);
    });
});

// ─── fireTriggers: the executed-actions invariant ───────────────────────────────

describe('fireTriggers (executed-actions invariant)', () => {
    // The delta is a journal of ATTEMPTS — replaced and fizzled entries stay in it,
    // marked via meta, for animation/history. Triggers observe FACTS: "whenever X
    // happens" means happened, so fireTriggers must skip marked entries. A minimal
    // synthetic DSL keeps this game-agnostic: one watcher entity whose trigger
    // fires on every DAMAGE_TARGET it observes.
    const watcherDsl: any = {
        counters: [], fields: [{ id: 'zone', name: 'Zone', isOrdered: false, perPlayer: false }],
        phases: { p: { id: 'p', name: 'P', shouldAdvance: () => false } },
        turns: { t: { id: 't', name: 'T', phases: ['p'] } },
        gameActions: {},
        cards: {
            watcher: {
                id: 'watcher',
                triggers: { w: { on: 'DAMAGE_TARGET', handle: () => [{ type: 'FIRED' }] } },
            },
        },
    };
    const watcherState: any = {
        players: [], counters: {}, fields: { zone: [{ id: 'w1', entityId: 'watcher' }] },
        turnState: { activePlayerId: null, turnId: null, phaseId: 'p', turnNumber: 0, playerTurnCounts: {} },
        effects: [{ instanceId: 't1', sourceInstanceId: 'w1', sourceTemplateId: 'watcher', kind: 'trigger', key: 'w', order: 0 }],
        seed: 's', nonce: 0,
    };

    it('fires on executed actions but not on replaced or fizzled journal entries', () => {
        const replaced = { type: 'DAMAGE_TARGET', payload: {}, meta: { replacedByEffect: 'shield_x' } };
        const fizzled = { type: 'DAMAGE_TARGET', payload: {}, meta: { fizzled: 'target vanished' } };
        const executed = { type: 'DAMAGE_TARGET', payload: {} };

        const out = fireTriggers(watcherDsl, watcherState, [replaced, fizzled, executed]);
        expect(out).toEqual([{ type: 'FIRED' }]); // exactly one fire — the executed hit
    });
});
