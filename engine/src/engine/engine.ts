import { GameAction, GameDefinition, GameState, DispatchResult, TurnState, SettleResult } from './types.js';
import { deepFreeze } from './utility.js';
import { engineActionRegistry, ENGINE_EVENT_TYPES, validateDsl } from './actions.js';

const MAX_AUTO_ADVANCE_ITERATIONS = 100;
/** Hard ceiling on actions resolved by a single drain. A drain that reaches it
 *  is looping — a replacement effect that never removes its own condition, or
 *  an action that re-enqueues itself — and throwing loudly beats hanging the
 *  process. Far above any legitimate batch (the other two loops are bounded;
 *  this is the innermost and was not). */
const MAX_DRAIN_ACTIONS = 10_000;

// ─── createGameState ─────────────────────────────────────────────────────────────


/**
 * Pure initialization function. Produces a raw game state from a DSL definition.
 * Does NOT call phase hooks (onEnter/onExit) or resolveTurn — that is the
 * responsibility of settleState, which settles the state after construction.
 *
 * `setupConfig` is a pure per-player input parameter — the engine never
 * interprets it, and it never touches state: it is handed straight to the
 * DSL's `onSetup` hook as an argument. Decklists, hero/class picks,
 * commanders, starting resources: all game concepts, all carried here, all
 * the DSL's business (a deck is just a field of entities the DSL builds in
 * onSetup).
 */
export function createGameState<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    seed: string,
    numPlayers: number = 2,
    setupConfig?: Record<string, unknown>
): GameState<TCounters, TFields, TCardDef, TEntityDef> {
    validateDsl(dsl);

    if (numPlayers < 1) {
        throw new Error(`numPlayers must be at least 1, got ${numPlayers}`);
    }

    const players = Array.from({ length: numPlayers }, (_, i) => `player_${i + 1}`);

    const counters: Record<string, unknown> = {};
    const fields: Record<string, unknown> = {};

    // Initialize Counters. Values are taken LITERALLY from the definition —
    // the engine interprets no sentinels (a player-typed counter that should
    // start at "the first player" is bound by the DSL's onSetup, which has
    // state.players in hand; turn order is game policy, not engine knowledge).
    dsl.counters.forEach(counter => {
        const initialValue: number | string | boolean = counter.initialValue;

        if (counter.perPlayer) {
            counters[counter.id] = {};
            players.forEach(playerId => {
                (counters[counter.id] as Record<string, unknown>)[playerId] = initialValue;
            });
        } else {
            counters[counter.id] = initialValue;
        }
    });

    // Initialize Fields
    dsl.fields.forEach(field => {
        if (field.perPlayer) {
            fields[field.id] = {};
            players.forEach(playerId => {
                (fields[field.id] as Record<string, unknown>)[playerId] = [];
            });
        } else {
            fields[field.id] = [];
        }
    });

    // Initialize Turn State base
    const activePlayerId = players.length > 0 ? players[0]! : null;
    let turnId = dsl.initialTurnId || Object.keys(dsl.turns)[0] || null;
    let phaseId = dsl.initialPhaseId || null;

    if (turnId && !phaseId) {
        const turn = dsl.turns[turnId];
        if (turn && turn.phases.length > 0) {
            phaseId = turn.phases[0]!;
        }
    }

    // Initialize per-player turn counts to 0
    const playerTurnCounts: Record<string, number> = {};
    players.forEach(p => { playerTurnCounts[p] = 0; });

    const turnState: TurnState = {
        activePlayerId,
        turnId,
        phaseId,
        turnNumber: 0,
        playerTurnCounts,
    };

    const skeleton: GameState<TCounters, TFields, TCardDef, TEntityDef> = {
        players,
        counters: counters as TCounters,
        fields: fields as TFields,
        turnState,
        effects: [],
        // The engine never manufactures entropy — the caller supplies the seed
        // (e.g. crypto.randomUUID(), a server-assigned seed, or a fixed seed for
        // tests/replay). Persisting it here makes the whole game deterministically
        // replayable from `seed` + the action log.
        seed,
        nonce: 0
    };

    // Run the DSL's setup transform (hydrate/shuffle/deal decks, seat heroes,
    // seed pregame choices) with `setupConfig` as a plain argument — it never
    // touches state, so there is nothing to strip or clean up later. The
    // returned state is the game FULLY SET UP but with the clock not started;
    // settleState journals GAME_SETUP, runs the setup→play gate, and begins
    // play.
    return dsl.setup?.onSetup
        ? dsl.setup.onSetup(skeleton, setupConfig)
        : skeleton;
}

/**
 * Reserved `turnState.phaseId` while the setup→play gate (GameDefinition.setup)
 * holds the game back: the settled state rests here — no START_TURN, no
 * resolveTurn, no initial onEnter — until a dispatch's settled state satisfies
 * `setup.shouldAdvance`. Not a real phase: `dsl.phases` may not declare it
 * (validateDsl) and evaluatePhaseAdvancement ignores it.
 */
export const SETUP_PHASE_ID = 'setup';

// ─── settleState ─────────────────────────────────────────────────────────────────

/**
 * Pure function that takes a raw game state, runs the initial turn resolution and phase hooks,
 * evaluates any automatic phase advancements, and returns the settled, frozen starting state.
 */
export function settleState<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>, 
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>
): SettleResult<TCounters, TFields, TCardDef, TEntityDef> {
    const delta: GameAction[] = [];
    const queue: GameAction[] = [];
    const enqueue = (action: GameAction) => {
        queue.push(action);
    };

    // The DSL's onSetup already ran inside createGameState (with setupConfig
    // as a direct argument — setup input never rides the state). From here on
    // settleState only starts the game: journal, gate, clock.
    let currentState = state;

    // Emit initial setup event log
    enqueue({
        type: 'GAME_SETUP',
        payload: {
            players: currentState.players
        }
    });

    // Drain the setup event log before the gate check — a gated game still
    // records GAME_SETUP in its settle delta. (Setup itself is an unlogged
    // pure transform: onSetup's hydration/dealing produces no journal
    // entries, by design.)
    currentState = drainQueue(dsl, currentState, queue, delta, { runGuards: false });

    // The setup→play gate: the same contract as a phase's shouldAdvance,
    // applied to the game's first transition. While it holds the game back,
    // the settled state rests at the reserved 'setup' phase — the game clock
    // (resolveTurn, START_TURN, the initial phase's onEnter) has NOT started.
    if (dsl.setup?.shouldAdvance && !dsl.setup.shouldAdvance(currentState)) {
        currentState = {
            ...currentState,
            turnState: { ...currentState.turnState, phaseId: SETUP_PHASE_ID },
        };
        currentState = settleStateBasedActions(dsl, currentState, delta, 0);
        deepFreeze(currentState);
        return { state: currentState, delta };
    }

    currentState = beginPlay(dsl, currentState, delta);
    currentState = evaluatePhaseAdvancement(dsl, currentState, undefined, delta);
    currentState = settleStateBasedActions(dsl, currentState, delta, 0);

    deepFreeze(currentState);

    return { state: currentState, delta };
}

/**
 * Starts the game clock: resolveTurn (which sees the post-setup, post-decision
 * state), START_TURN, the initial phase pointer, and the initial phase's
 * onEnter — drained into `delta`. Called by settleState when the setup gate
 * passes immediately (or is not declared), or by dispatch from the action
 * whose settled state satisfies it.
 */
function beginPlay<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    delta: GameAction[]
): GameState<TCounters, TFields, TCardDef, TEntityDef> {
    const queue: GameAction[] = [];
    const enqueue = (action: GameAction) => { queue.push(action); };
    let currentState = state;

    // Resolve the initial turn/phase — the DSL can override what the first
    // player's first turn looks like (e.g. MTG skips draw, GA starts at main).
    let nextTurnId = currentState.turnState.turnId;
    let nextPhaseId = nextTurnId ? dsl.turns[nextTurnId]?.phases[0] ?? null : null;
    if (dsl.resolveTurn && currentState.turnState.activePlayerId) {
        const resolved = dsl.resolveTurn(currentState, currentState.turnState.activePlayerId);
        const turn = dsl.turns[resolved.turnId];
        if (turn) {
            nextTurnId = resolved.turnId;
            nextPhaseId = resolved.startPhaseId ?? turn.phases[0]!;
        }
    }

    if (currentState.turnState.activePlayerId && nextTurnId) {
        enqueue({
            type: 'START_TURN',
            playerId: currentState.turnState.activePlayerId,
            payload: {
                turnId: nextTurnId,
                turnNumber: currentState.turnState.turnNumber
            }
        });
    }

    currentState = {
        ...currentState,
        turnState: {
            ...currentState.turnState,
            turnId: nextTurnId,
            phaseId: nextPhaseId
        }
    };

    // Fire onEnter for the initial phase
    const initialPhase = nextPhaseId ? dsl.phases[nextPhaseId] : undefined;
    if (initialPhase?.onEnter) {
        initialPhase.onEnter(currentState).forEach(enqueue);
    }

    return drainQueue(dsl, currentState, queue, delta, { runGuards: false });
}

// ─── dispatch (public API) ───────────────────────────────────────────────────────

export function dispatch<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>, 
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>, 
    action: GameAction
): DispatchResult<TCounters, TFields, TCardDef, TEntityDef> {
    // MOVE_TO_NEXT_PHASE is an engine action (bypasses DSL guards): force exactly
    // one advance, resolve it, then let evaluatePhaseAdvancement auto-advance on.
    if (action.type === 'MOVE_TO_NEXT_PHASE') {
        if (state.turnState.phaseId === SETUP_PHASE_ID) {
            return {
                state, previousState: state, delta: [],
                error: 'The game has not begun: setup decisions are still pending.',
            };
        }
        const delta: GameAction[] = [];

        let currentState = advanceOnce(dsl, state, delta);
        currentState = evaluatePhaseAdvancement(dsl, currentState, action, delta);
        currentState = settleStateBasedActions(dsl, currentState, delta, 0);

        deepFreeze(currentState);
        return { state: currentState, previousState: state, delta };
    }

    // Look up root action definition
    const rootActionDef = dsl.gameActions[action.type];
    if (!rootActionDef) {
        return {
            state,
            previousState: state,
            delta: [],
            error: `Unknown action type '${action.type}'. Available actions: ${Object.keys(dsl.gameActions).join(', ')}`
        };
    }

    // Guard check on root action — runs against the original IMMUTABLE state.
    // The root action is player/UI input, hence 'external' origin.
    if (rootActionDef.guard) {
        const guardResult = rootActionDef.guard(state, action, { origin: 'external' });
        if (guardResult !== true) {
            return {
                state,
                previousState: state,
                delta: [],
                error: guardResult
            };
        }
    }

    let currentState = state;
    const delta: GameAction[] = [];
    const queue: GameAction[] = [action];
    // Cursor into `delta` already shown to onStateSettled — lets it see only the
    // actions resolved since its last check (see the `recentActions` param).
    let settledIndex = 0;

    while (true) {
        // Drain all currently queued actions. Triggered/effect actions re-run their
        // guards ('internal'); the root action was already guarded ('external').
        currentState = drainQueue(dsl, currentState, queue, delta, { runGuards: true, rootAction: action });

        // After the queue fully drains, run the DSL's state-based actions. Effect
        // expiry is one such SBA and is the DSL's responsibility — DSLs that use
        // effects call `sweepEffects` (from dsls/shared) inside this hook.
        if (dsl.onStateSettled) {
            const recentActions = delta.slice(settledIndex);
            settledIndex = delta.length;
            dsl.onStateSettled(currentState, recentActions).forEach(a => queue.push(a));
        }

        // Both the drain and the SBA check produced nothing — we are fully settled.
        if (queue.length === 0) break;
    }

    // The setup→play gate: if this dispatch's settled state satisfies it, the
    // game clock starts HERE — this delta carries the entire game start.
    if (currentState.turnState.phaseId === SETUP_PHASE_ID
        && (!dsl.setup?.shouldAdvance || dsl.setup.shouldAdvance(currentState))) {
        currentState = beginPlay(dsl, currentState, delta);
    }

    // Phase advancement runs once, after all queued actions are resolved. It
    // fully resolves any advance (and logs it to delta) — no re-drain here.
    currentState = evaluatePhaseAdvancement(dsl, currentState, action, delta);
    // Effects from phase-entry hooks may create new state-based conditions
    // (deaths, expired modifiers); sweep them within this same dispatch.
    currentState = settleStateBasedActions(dsl, currentState, delta, settledIndex);

    deepFreeze(currentState);
    return { state: currentState, previousState: state, delta };
}

// ─── availableActions (the query counterpart of dispatch) ────────────────────────
//
// dispatch VERIFIES one action; availableActions ENUMERATES what's legal. It is
// the query half the purity/determinism north star always implied (MCTS's
// getLegalMoves) — one list four consumers can share: UI affordances, search AI,
// coverage fuzzers, sim drivers. Zero game knowledge lives here: each DSL action
// declares its own candidate space via `enumerate`; the engine only generates and
// filters. The filter is the action's OWN `guard` at `external` origin — the exact
// predicate `dispatch` applies to a root action — so `availableActions` and a
// dry-run dispatch agree by construction: for a root action, dispatch returns an
// error IFF the external guard rejects (execute/drain never set a top-level error),
// so `guard(...) === true` ⟺ `dispatch(...).error === undefined`. Enumerate hooks
// may over-produce freely; the guard is the sole authority on legality.

/**
 * Every action `playerId` may legally take in `state`: the union of each action
 * definition's `enumerate` candidates, kept only where its `guard` (origin
 * `external`) accepts. Pure and read-only — no dispatch, no mutation. Actions
 * without an `enumerate` hook (effect-only / engine-internal) contribute nothing.
 */
export function availableActions<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    playerId: string
): GameAction[] {
    const out: GameAction[] = [];
    for (const def of Object.values(dsl.gameActions)) {
        if (!def.enumerate) continue;
        for (const candidate of def.enumerate(state, playerId)) {
            if (!def.guard || def.guard(state, candidate, { origin: 'external' }) === true) {
                out.push(candidate);
            }
        }
    }
    return out;
}

/**
 * Policy controlling how {@link drainQueue} treats queued DSL actions.
 *  - `runGuards`: re-run each queued action's guard (as `internal` origin) before
 *    executing it. A rejection fizzles the action (marked `meta.fizzled` in the
 *    delta, effect skipped) rather than throwing — an internal rejection means an
 *    earlier action in the batch raced it, which is a game event, not a bug. The
 *    main dispatch loop guards triggered/effect actions; engine-internal drains
 *    (phase advancement, state-based actions) do not, since those actions are
 *    engine-produced, not player input.
 *  - `rootAction`: the already-externally-guarded root action, which must be
 *    executed but never re-guarded. Only meaningful when `runGuards` is true.
 */
interface DrainPolicy {
    runGuards: boolean;
    rootAction?: GameAction;
}

/**
 * Drains a queue of actions to completion, threading state through each and
 * appending every dequeued action to `delta` in FIFO (chronological) order.
 * Engine actions are applied via the registry; DSL actions are executed and
 * their returned intents enqueued. This is the single drain primitive shared by
 * `dispatch`, phase advancement, and state-based-action settling — the caller
 * must NOT re-drain the queue afterwards (doing so previously double-applied
 * non-idempotent engine actions).
 *
 * An unknown action type is a bug and throws — except `MOVE_TO_NEXT_PHASE`, an
 * engine-owned marker enqueued by `advancePhase` that carries no reducer and
 * exists only as a delta log entry.
 */
function drainQueue<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    queue: GameAction[],
    delta: GameAction[],
    policy: DrainPolicy
): GameState<TCounters, TFields, TCardDef, TEntityDef> {
    let currentState = state;
    const enqueue = (act: GameAction) => queue.push(act);
    let resolved = 0;

    while (queue.length > 0) {
        if (++resolved > MAX_DRAIN_ACTIONS) {
            throw new Error(
                `Queue drain exceeded ${MAX_DRAIN_ACTIONS} actions (last: '${queue[0]!.type}'). ` +
                `An action is re-enqueueing itself, or a replacement effect is not removing its own condition.`
            );
        }
        const current = queue.shift()!;
        delta.push(current);

        // Replacement-effect interception. A replacement rewrites the pending
        // action: the original stays in the delta (the attempt is visible for
        // animation/replay) but does NOT execute; the replacements resolve in its
        // place, next. The replacing effect is expected to remove the condition
        // that triggered it (e.g. pop the shield), so this does not loop.
        if (dsl.replaceAction) {
            const replacement = dsl.replaceAction(currentState, current);
            if (replacement !== null) {
                // Provenance: mark the replaced action with the causing effect, and
                // point each replacement back at the original by its delta index.
                // The delta entry is REPLACED with a stamped copy — never mutated in
                // place — because `current` may be the caller's own action object
                // (the dispatch root), and the engine must not mutate its inputs.
                const originalIndex = delta.length - 1; // `current` was just pushed
                // Mark the original as replaced (its reducer is skipped below) so
                // actionExecuted reports it as NOT run — even when the DSL's
                // replacement carried no effectId (effectId is optional provenance,
                // not the executed/skipped signal). Stamped, never mutated in place,
                // because `current` may be the caller's own action object.
                delta[originalIndex] = {
                    ...current,
                    meta: {
                        ...current.meta,
                        replaced: true,
                        ...(replacement.effectId !== undefined ? { replacedByEffect: replacement.effectId } : {}),
                    },
                };
                for (let i = replacement.actions.length - 1; i >= 0; i--) {
                    const repl = replacement.actions[i]!;
                    queue.unshift({ ...repl, meta: { ...repl.meta, replacesActionIndex: originalIndex } });
                }
                continue;
            }
        }

        const engineHandler = engineActionRegistry[current.type];
        if (engineHandler) {
            currentState = engineHandler(currentState, current, dsl, enqueue);
            continue;
        }

        const actionDef = dsl.gameActions[current.type];
        if (!actionDef) {
            // Engine-emitted lifecycle events with no DSL handler are no-op log
            // markers. Any other unknown type is a bug; surface it instead of
            // silently dropping the action (which would leave effects unresolved).
            if (ENGINE_EVENT_TYPES.has(current.type)) continue;
            throw new Error(
                `Queued action type '${current.type}' is unknown. ` +
                `Available actions: ${Object.keys(dsl.gameActions).join(', ')}`
            );
        }

        // Queued (non-root) actions are enqueued by the engine mid-resolution →
        // 'internal' origin. The root action was already guarded externally.
        // A guard rejection here is a *raced effect*, not a bug: an earlier action
        // in the same batch removed the target or invalidated the condition (e.g.
        // two queued destroys where the first one's death effect ate the second's
        // target). The action FIZZLES — it stays in the delta as an attempt, marked
        // `meta.fizzled` with the reason, and its effect never runs. (Unknown action
        // *types* still throw above — a typo is a bug, a race is a game event.)
        if (policy.runGuards && current !== policy.rootAction && actionDef.guard) {
            const guardResult = actionDef.guard(currentState, current, { origin: 'internal' });
            if (guardResult !== true) {
                delta[delta.length - 1] = { ...current, meta: { ...current.meta, fizzled: guardResult } };
                continue;
            }
        }

        queue.push(...actionDef.execute(currentState, current));
    }

    return currentState;
}

/**
 * Resolves the DSL's state-based actions to a fixed point, logging everything to
 * `delta`. Repeatedly runs `onStateSettled` and drains what it enqueues until it
 * produces nothing new. Used after phase advancement and in `settleState` so that
 * effects from phase-entry / setup hooks (deaths, expired modifiers) are swept
 * within the same dispatch rather than deferred to the next one.
 *
 * It works on its own queue via `drainQueue`, so it never re-drains actions another
 * stage already applied — the double-application hazard is structurally avoided.
 */
function settleStateBasedActions<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    delta: GameAction[],
    settledIndex: number
): GameState<TCounters, TFields, TCardDef, TEntityDef> {
    if (!dsl.onStateSettled) return state;

    let currentState = state;
    let cursor = settledIndex;
    let iterations = 0;
    while (true) {
        if (iterations >= MAX_AUTO_ADVANCE_ITERATIONS) {
            throw new Error(
                `State-based action resolution exceeded ${MAX_AUTO_ADVANCE_ITERATIONS} iterations. ` +
                `Check your DSL's onStateSettled for a sweep that never settles.`
            );
        }
        const recentActions = delta.slice(cursor);
        cursor = delta.length;
        const queue = dsl.onStateSettled(currentState, recentActions);
        if (queue.length === 0) break;
        // Guard policy matches the main dispatch loop's treatment of
        // onStateSettled products: DSL actions re-run their guards as
        // 'internal' (a rejection fizzles — a raced SBA is a game event).
        // One producer, one policy.
        currentState = drainQueue(dsl, currentState, queue, delta, { runGuards: true });
        iterations++;
    }
    return currentState;
}

/**
 * Repeatedly advances the phase while the current phase's `shouldAdvance` holds,
 * fully resolving each advance (onExit/onEnter hooks, START/END_TURN, etc.) into
 * `delta` before re-checking. Only the first check sees `evaluationAction`.
 */
function evaluatePhaseAdvancement<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    evaluationAction: GameAction | undefined,
    delta: GameAction[]
): GameState<TCounters, TFields, TCardDef, TEntityDef> {
    let currentState = state;
    let iterations = 0;

    while (true) {
        if (iterations >= MAX_AUTO_ADVANCE_ITERATIONS) {
            throw new Error(
                `Phase auto-advancement exceeded ${MAX_AUTO_ADVANCE_ITERATIONS} iterations ` +
                `(stuck at phase '${currentState.turnState.phaseId}'). ` +
                `Check your DSL's shouldAdvance/onEnter for infinite loops.`
            );
        }

        const { phaseId } = currentState.turnState;
        const phaseDef = phaseId ? dsl.phases[phaseId] : undefined;

        if (phaseDef && phaseDef.shouldAdvance(currentState, iterations === 0 ? evaluationAction : undefined)) {
            currentState = advanceOnce(dsl, currentState, delta);
            iterations++;
        } else {
            break;
        }
    }

    return currentState;
}

/**
 * One full phase advance. The departing phase's onExit actions drain against
 * the PRE-advance state — an exit effect belongs to the phase that declared
 * it (the same principle as the setup gate: hook actions resolve under the
 * state they were declared for). Only then does the pointer move, and the
 * advance's own queue (turn bookkeeping, the MOVE_TO_NEXT_PHASE marker, the
 * next phase's onEnter) drains against the new phase.
 */
function advanceOnce<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    delta: GameAction[]
): GameState<TCounters, TFields, TCardDef, TEntityDef> {
    let currentState = state;
    const { phaseId } = currentState.turnState;
    const phaseDef = phaseId ? dsl.phases[phaseId] : undefined;
    if (phaseDef?.onExit) {
        currentState = drainQueue(dsl, currentState, [...phaseDef.onExit(currentState)], delta, { runGuards: false });
    }
    const queue: GameAction[] = [];
    currentState = advancePhase(dsl, currentState, act => queue.push(act));
    return drainQueue(dsl, currentState, queue, delta, { runGuards: false });
}

function advancePhase<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>, 
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    enqueue: (act: GameAction) => void
): GameState<TCounters, TFields, TCardDef, TEntityDef> {
    const { turnId, phaseId, activePlayerId } = state.turnState;
    if (!turnId || !phaseId || !activePlayerId) return state;

    const turn = dsl.turns[turnId];
    if (!turn) return state;

    // onExit already ran (drained by advanceOnce against the pre-advance
    // state) — this function only moves the pointer and fires entry effects.
    const mutableState = state;

    const phaseIndex = turn.phases.indexOf(phaseId);
    let nextPhaseId: string;
    let nextTurnId = turnId;
    let nextActivePlayerId = activePlayerId;
    let nextTurnNumber = state.turnState.turnNumber;
    const nextPlayerTurnCounts = { ...state.turnState.playerTurnCounts };

    // A phase may override its successor from state (PhaseDefinition.next) —
    // consulted against the post-onExit state, before the index math. A non-null
    // route is an IN-TURN transition: the turn, active player, and turn counts
    // are untouched even if this phase sits at the end of the list.
    const routed = dsl.phases[phaseId]?.next?.(state) ?? null;
    if (routed !== null) {
        if (!dsl.phases[routed]) {
            throw new Error(`Phase '${phaseId}' routed to unknown phase '${routed}' (next() must return a defined phase id or null).`);
        }
        nextPhaseId = routed;
    } else if (phaseIndex === -1) {
        // A detached phase (absent from this turn's phase list) has no positional
        // successor — reaching here means its next() declined to route, which
        // would otherwise silently restart the turn's phase list.
        throw new Error(`Detached phase '${phaseId}' is not in turn '${turnId}' and its next() returned no route.`);
    } else if (phaseIndex < turn.phases.length - 1) {
        // Still within the current turn — advance to the next phase
        nextPhaseId = turn.phases[phaseIndex + 1]!;
    } else {
        // Turn is ending — record completion and resolve the next turn
        nextPlayerTurnCounts[activePlayerId] = (nextPlayerTurnCounts[activePlayerId] ?? 0) + 1;
        nextTurnNumber += 1;

        // Determine next player (round-robin default)
        const playerIndex = state.players.indexOf(activePlayerId);
        const nextPlayerIndex = (playerIndex + 1) % state.players.length;
        nextActivePlayerId = state.players[nextPlayerIndex]!;

        // Let the DSL resolve what turn/phase the next player should use —
        // and, optionally, WHO that player is (extra turns): a returned
        // activePlayerId overrides the rotation. The DSL owns the rules
        // (counters, consumption); the engine just honors the answer.
        if (dsl.resolveTurn) {
            const resolved = dsl.resolveTurn(state, nextActivePlayerId);
            if (resolved.activePlayerId !== undefined) {
                if (!state.players.includes(resolved.activePlayerId)) {
                    throw new Error(`resolveTurn returned unknown player '${resolved.activePlayerId}'.`);
                }
                nextActivePlayerId = resolved.activePlayerId;
            }
            nextTurnId = resolved.turnId;
            const nextTurn = dsl.turns[nextTurnId];
            nextPhaseId = resolved.startPhaseId ?? nextTurn!.phases[0]!;
        } else {
            nextPhaseId = turn.phases[0]!;
        }

        // Emit END_TURN for ending player and START_TURN for starting player
        enqueue({
            type: 'END_TURN',
            playerId: activePlayerId,
            payload: {
                turnId,
                turnNumber: nextTurnNumber - 1
            }
        });
        enqueue({
            type: 'START_TURN',
            playerId: nextActivePlayerId,
            payload: {
                turnId: nextTurnId,
                turnNumber: nextTurnNumber
            }
        });
    }

    let nextState: GameState<TCounters, TFields, TCardDef, TEntityDef> = {
        ...mutableState,
        turnState: {
            ...mutableState.turnState,
            phaseId: nextPhaseId,
            turnId: nextTurnId,
            activePlayerId: nextActivePlayerId,
            turnNumber: nextTurnNumber,
            playerTurnCounts: nextPlayerTurnCounts
        }
    };

    // The phase-change marker goes into the journal BEFORE the new phase's
    // entry effects: a delta reader (or a trigger keyed on the marker) must see
    // "the phase changed" precede what happened because it changed.
    enqueue({
        type: 'MOVE_TO_NEXT_PHASE',
        payload: {
            turnId: nextTurnId,
            phaseId: nextPhaseId,
            activePlayerId: nextActivePlayerId
        }
    });

    // Fire onEnter for the new phase
    const nextPhaseDef = dsl.phases[nextPhaseId];
    if (nextPhaseDef?.onEnter) {
        nextPhaseDef.onEnter(nextState).forEach(enqueue);
    }

    return nextState;
}

// ─── Game class ──────────────────────────────────────────────────────────────────

/**
 * Stateful wrapper class around the pure game reducer loop.
 * Stores the current state reference and provides simple ergonomics for UI/session coordinators.
 */
export class Game<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
> {
    public state: GameState<TCounters, TFields, TCardDef, TEntityDef>;
    public readonly dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>;
    /** Delta log from initial game setup (GAME_SETUP, START_TURN events). */
    public readonly initialDelta: GameAction[];

    constructor(dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>, seed: string, numPlayers: number = 2, setupConfig?: Record<string, unknown>) {
        this.dsl = dsl;
        const initial = createGameState(dsl, seed, numPlayers, setupConfig);
        const settled = settleState(dsl, initial);
        this.state = settled.state;
        this.initialDelta = settled.delta;
    }

    public dispatch(action: GameAction): DispatchResult<TCounters, TFields, TCardDef, TEntityDef> {
        const result = dispatch(this.dsl, this.state, action);
        if (!result.error) {
            this.state = result.state;
        }
        return result;
    }
}
