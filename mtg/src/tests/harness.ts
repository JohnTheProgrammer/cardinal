// ─── Shared MTG test harness ─────────────────────────────────────────────────
// The setup/drive helpers used across the MTG test tier. Extracted verbatim
// from mtg.test.ts so per-card (`dsls/mtg/cards/<id>/card.test.ts`) and
// per-mechanic (`tests/mtg/<mechanic>.test.ts`) files import ONE canonical
// driver instead of each redefining `act`/`passUntil`/combat helpers. This is a
// plain module, NOT a suite — no `.test` suffix, so jest never runs it directly.

import { createGameState, settleState, dispatch } from '@cardinal/engine/engine/index.js';
import { mtgDsl, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgCrownStealRow } from '../index.js';
import { GameState } from '@cardinal/engine/engine/types.js';

export type MState = GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

// ─── Instance & state builders ───────────────────────────────────────────────

/** A minimal card instance for `entityId`, copying the def's identity fields. */
export function mtgCard(id: string, entityId: string): MtgCardInstance {
    const def = mtgDsl.cards![entityId]!;
    return {
        id, entityId, name: def.name, types: def.types,
        ...(def.manaCost !== undefined ? { manaCost: def.manaCost } : {}),
        ...(def.producesMana !== undefined ? { producesMana: def.producesMana } : {}),
    };
}

/** A battlefield-ready creature instance (untapped, not sick, no damage). */
export const readyCreature = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } });

/** Hand-built mid-game state (mirrors the HS test builder): defaults to
 *  player_1's main1 with priority, overridable per test. */
export function makeState(opts: {
    seed?: string;
    activePlayerId?: string;
    phaseId?: string;
    priority?: string;
    health?: Record<string, number>;
    floating?: Record<string, string>;
    hand?: Record<string, MtgCardInstance[]>;
    deck?: Record<string, MtgCardInstance[]>;
    battlefield?: Record<string, MtgCardInstance[]>;
    graveyard?: Record<string, MtgCardInstance[]>;
    exile?: Record<string, MtgCardInstance[]>;
    stack?: MtgCardInstance[];
} = {}): MState {
    const active = opts.activePlayerId ?? 'player_1';
    return {
        players: ['player_1', 'player_2'],
        counters: {
            health: opts.health ?? { player_1: 20, player_2: 20 },
            poison: { player_1: 0, player_2: 0 },
            energy: { player_1: 0, player_2: 0 },
            experience: { player_1: 0, player_2: 0 },
            spells_cast_this_turn: { player_1: 0, player_2: 0 },
            creature_spells_cast_this_turn: { player_1: 0, player_2: 0 },
            pending_creature_entry_counters: { player_1: 0, player_2: 0 },
            spells_cast_this_game: { player_1: 0, player_2: 0 },
            life_gained_this_turn: { player_1: 0, player_2: 0 },
            life_lost_this_turn: { player_1: 0, player_2: 0 },
            city_blessing: { player_1: false, player_2: false },
            priority: opts.priority ?? active,
            floating_mana: opts.floating ?? { player_1: '', player_2: '' },
            floating_mana_restricted: { player_1: '', player_2: '' },
            floating_mana_typed: { player_1: '', player_2: '' },
            floating_mana_artifact: { player_1: '', player_2: '' },
            floating_mana_legendary: { player_1: '', player_2: '' },
            floating_mana_combat: { player_1: '', player_2: '' },
            floating_mana_haste: { player_1: '', player_2: '' },
            extra_turns: { player_1: 0, player_2: 0 },
            extra_combats: { player_1: 0, player_2: 0 },
            combat_reentry: false,
            end_turn_requested: false,
            day_night: '',
            spells_cast_by_last_active: 0,
            permanents_left_this_turn: { player_1: 0, player_2: 0 },
            cards_left_graveyard_this_turn: { player_1: 0, player_2: 0 },
            monarch: '',
            consecutive_passes: 0,
            lands_played_this_turn: { player_1: 0, player_2: 0 },
            decked: { player_1: false, player_2: false },
            cards_drawn_this_turn: { player_1: 0, player_2: 0 },
            mulligans_taken: { player_1: 0, player_2: 0 },
            creatures_attacked_this_turn: 0,
            creatures_attacked_this_combat: 0,
            first_strike_combat: false,
            cant_gain_life: { player_1: false, player_2: false },
            game_over: false,
            winner: '',
            entity_seq: 0,
        },
        fields: {
            deck: opts.deck ?? { player_1: [], player_2: [] },
            hand: opts.hand ?? { player_1: [], player_2: [] },
            graveyard: opts.graveyard ?? { player_1: [], player_2: [] },
            exile: opts.exile ?? { player_1: [], player_2: [] },
            command: { player_1: [], player_2: [] },
            battlefield: opts.battlefield ?? { player_1: [], player_2: [] },
            stack: opts.stack ?? [],
            pending_choices: [],
        },
        turnState: {
            activePlayerId: active,
            turnId: 'standard_turn',
            phaseId: opts.phaseId ?? 'main1',
            turnNumber: 2,
            playerTurnCounts: { player_1: 1, player_2: 1 },
        },
        // The standing crown-steal rule is seeded at construction in real games
        // (onSetup); mirror that here so becomeMonarch never has to add it.
        effects: [mtgCrownStealRow('player_1')],
        seed: opts.seed ?? 'mtg-b',
        nonce: 0,
    };
}

// ─── Setup helpers ───────────────────────────────────────────────────────────

/** A fresh 2-player lands-only game: 20 Islands vs 20 Mountains, settled. */
export function newGame(seed = 'mtg-a') {
    const raw = createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(
        mtgDsl, seed, 2,
        { player_1: { decks: { main: Array(20).fill('island') } }, player_2: { decks: { main: Array(20).fill('mountain') } } },
    );
    let s = settleState(mtgDsl, raw).state;
    // Answer the opening mulligan choices (both keep) — tests below start
    // past the pregame decisions (which have their own describe block).
    for (let i = 0; s.fields.pending_choices[0]?.entityId === 'mulligan'; i++) {
        if (i > 10) throw new Error('mulligan choices did not clear');
        const c = s.fields.pending_choices[0]!;
        const res = dispatch(mtgDsl, s, {
            type: 'SUBMIT_CHOICE', playerId: c.counters!.chooser as string,
            payload: { choiceId: c.id, answer: { keep: true, bottom: [] } },
        });
        if (res.error) throw new Error(`keep: ${res.error}`);
        s = res.state;
    }
    return s;
}

export const act = (state: MState, type: string, playerId: string, payload?: Record<string, unknown>) =>
    dispatch(mtgDsl, state, { type, playerId, ...(payload ? { payload } : {}) });

/** Both players keep passing priority until the game reaches `phaseId` for
 *  `activePlayerId` — answering any cleanup discard demands along the way
 *  (first cards in hand go), the way a real player crossing turns must. */
export function passUntil(state: MState, phaseId: string, activePlayerId = state.turnState.activePlayerId): MState {
    let s = state;
    for (let i = 0; i < 200; i++) {
        if (s.turnState.phaseId === phaseId && s.turnState.activePlayerId === activePlayerId) return s;
        const choice = s.fields.pending_choices[0];
        if (choice && choice.entityId === 'cleanup_discard') {
            const chooser = choice.counters!.chooser as string;
            const excess = choice.counters!.excess as number;
            const discard = (s.fields.hand[chooser] || []).slice(0, excess).map(c => c.id);
            const res = act(s, 'SUBMIT_CHOICE', chooser, { answer: { discard } });
            if (res.error) throw new Error(res.error);
            s = res.state;
            continue;
        }
        // Combat declarations are turn-based pending choices now — auto-answer
        // them EMPTY when just crossing phases (declare nothing / block nothing).
        if (choice && choice.entityId === 'declare_attackers') {
            const res = act(s, 'SUBMIT_CHOICE', choice.counters!.chooser as string, { answer: { attackerIds: [] } });
            if (res.error) throw new Error(res.error);
            s = res.state;
            continue;
        }
        if (choice && choice.entityId === 'declare_blockers') {
            const res = act(s, 'SUBMIT_CHOICE', choice.counters!.chooser as string, { answer: { blocks: [] } });
            if (res.error) throw new Error(res.error);
            s = res.state;
            continue;
        }
        const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (res.error) throw new Error(res.error);
        s = res.state;
    }
    throw new Error(`passUntil never reached ${phaseId} for ${activePlayerId}`);
}

/** Combat is now turn-based: declaring attackers/blockers means answering the
 *  pending `declare_attackers`/`declare_blockers` choice the step posts as it
 *  opens (chooser = active player / defender). These helpers submit that
 *  answer, mirroring the old DECLARE_ATTACKERS/DECLARE_BLOCKERS actions. Many
 *  tests hand-build combat state (phaseId set directly, so onEnter never ran) —
 *  so if the choice isn't already pending, post it first (what onEnter does). */
export const ensureDeclareChoice = (s: MState, entityId: string, chooser: string): MState => {
    if (s.fields.pending_choices.some(c => c.entityId === entityId)) return s;
    const choice = { id: `choice_${entityId}_test`, entityId, name: entityId, type: 'choice', counters: { chooser } } as unknown as MtgCardInstance;
    return { ...s, fields: { ...s.fields, pending_choices: [...s.fields.pending_choices, choice] } };
};
export const declareAttackers = (s: MState, pid: string, attackerIds: string[], attackTargets?: Record<string, string>) =>
    act(ensureDeclareChoice(s, 'declare_attackers', pid), 'SUBMIT_CHOICE', pid,
        { answer: { attackerIds, ...(attackTargets ? { attackTargets } : {}) } });
export const declareBlockers = (s: MState, pid: string, blocks: { blockerId: string; attackerId: string }[]) =>
    act(ensureDeclareChoice(s, 'declare_blockers', pid), 'SUBMIT_CHOICE', pid, { answer: { blocks } });

export const handIds = (s: MState, pid: string) => (s.fields.hand[pid] || []).map(c => c.id);

/** Resolve the whole stack: repeatedly auto-answer `order_triggers` (identity
 *  order), delegate any other pending choice to `onChoice` (return null to
 *  leave it pending and stop), and pass priority while the stack is non-empty.
 *  Bounded + error-checked (project rule). Used by tests whose describe block
 *  has no local `drive` helper; triggered abilities now sit on the stack
 *  (CR 603.3) and must be resolved before their effect can be observed. */
export function drainStack(s: MState, onChoice?: (s: MState, pc: MtgCardInstance) => MState | null): MState {
    for (let i = 0; i < 60; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const res = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (res.error) throw new Error(res.error);
                s = res.state; continue;
            }
            if (onChoice) { const next = onChoice(s, pc); if (next) { s = next; continue; } }
            break; // unhandled pending choice — leave it pending and stop (per doc comment above)
        }
        if (s.fields.stack.length > 0) {
            const res = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (res.error) throw new Error(res.error);
            s = res.state; continue;
        }
        break;
    }
    return s;
}

/** A granted-keyword probe (the modifier Shore Up registers); `hasKeyword`
 *  isn't always in scope where this is used. */
export function hasKeywordTest(s: MState, claw: MtgCardInstance): boolean {
    return (s.effects ?? []).some(e => e.key === 'shore_buff' && e.targetId === claw.id);
}

// ─── Toolkit re-exports ──────────────────────────────────────────────────────
// So a per-card / per-mechanic test file pulls its WHOLE toolkit from this one
// module (helpers above + the engine/mtg/sim symbols the MTG tests use). Unused
// names are harmless (the project does not set noUnusedLocals).
export {
    createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions,
} from '@cardinal/engine/engine/index.js';
export type { GameState, GameAction } from '@cardinal/engine/engine/types.js';
export {
    addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower,
    calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword,
    targetingRestrictionError, instanceColors, instanceName,
} from '../index.js';
export type {
    MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance,
} from '../index.js';
export { mtgDsl } from '../index.js';
export { greedyMtgBot } from '../greedy.js';
