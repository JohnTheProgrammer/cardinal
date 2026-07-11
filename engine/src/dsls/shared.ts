import { GameState, GameAction, GameActionDefinition, GameDefinition, Effect, HydratedEntity, ReplacementResult } from '../engine/types.js';
import { findEntity, getBehaviorByTemplateId, modifyCounter, moveEntity, placeEntity, removeEntity, removeEffect, actionExecuted, internalOnly, addTrigger, addModifier, ModifyCounterPayload } from '../engine/index.js';

// ─── Mid-resolution choices (the pending-choice pattern) ────────────────────
//
// Promoted from the MTG DSL under the two-DSL rule when Hearthstone's mulligan
// became its second client. A "pending choice" is an entity resting in a
// `pending_choices` field: its template (an ordinary card def with `type:
// 'choice'`) carries validateAnswer/resolveChoice hooks, its `chooser` counter
// names the deciding player, and the FIFO head is THE open decision. Waiting
// is a state shape, never paused control flow — the same rest-state-plus-
// guards design as priority. DSLs opt in by declaring the field, prefixing
// player-facing guards with pendingChoiceError, and registering SUBMIT_CHOICE
// via createSubmitChoiceAction.

export interface PendingChoiceEntity {
    id: string;
    entityId: string;
    name?: string;
    counters?: Record<string, unknown>;
}

/** The open decision: the head of the pending_choices queue, or null. Loosely
 *  typed (like foldStatModifiers): the DSL declares the field; the pattern
 *  only needs its head's id/entityId/name/counters. */
export function pendingChoice(
    state: GameState<any, any, any, any>
): PendingChoiceEntity | null {
    const queue = (state.fields as { pending_choices?: PendingChoiceEntity[] }).pending_choices;
    return queue?.[0] ?? null;
}

/** Rejection reason while a mid-resolution choice awaits its answer, or null.
 *  A pending choice freezes EVERY player-facing action except the chooser's
 *  SUBMIT_CHOICE (and whatever exemptions a game's rules demand — MTG exempts
 *  mana abilities per CR 605.3a). Prepend to player-facing guards alongside
 *  gameOverError. */
export function pendingChoiceError(
    state: GameState<any, any, any, any>
): string | null {
    const choice = pendingChoice(state);
    return choice ? `Waiting for '${choice.counters?.chooser}' to decide: '${choice.name}'.` : null;
}

/**
 * Actions that post a pending choice: a PLACE_ENTITY of the choice entity
 * (id minted from entity_seq + a REQUIRED caller-supplied disambiguator — two
 * posts computed against one snapshot read the same seq; see spec §4.1a) plus
 * the seq bump. `params` ride the entity's counters next to `chooser`.
 */
export function postChoice(
    dsl: GameDefinition<any, any, any, any>,
    state: GameState<any, any, any, any>,
    choiceId: string,
    chooserId: string,
    params: Record<string, number | boolean | string>,
    uniq: string | number
): GameAction[] {
    const template = dsl.cards![choiceId]! as { name?: string; type?: string };
    const { base: seq, bump } = mintFromSeq(state);
    return [
        placeEntity({
            entity: {
                id: `choice_${choiceId}_${seq}_${uniq}`,
                entityId: choiceId,
                name: template.name,
                type: template.type,
                counters: { chooser: chooserId, ...params },
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: 'pending_choices',
        }),
        bump,
    ];
}

/**
 * The answer action, shared across games: validates the chooser and the
 * answer against the choice template's hooks, then removes the choice entity
 * and enqueues the template's resolveChoice continuation. Takes the DSL as a
 * lazy accessor (the dsl-ref pattern) because action definitions are built
 * before the DSL object is assembled.
 */
export function createSubmitChoiceAction(
    getDsl: () => GameDefinition<any, any, any, any>
): GameActionDefinition<any, any, any, any> {
    type ChoiceHooks = {
        validateAnswer?: (state: any, choice: any, answer: unknown, chooserId: string) => true | string;
        resolveChoice?: (state: any, choice: any, answer: unknown, chooserId: string) => GameAction[];
        /** Concurrent templates may be answered from anywhere in the queue —
         *  simultaneous decisions (HS's mulligan). Default (absent/false) is
         *  strict FIFO: only the head is answerable (MTG's rounds). */
        concurrent?: boolean;
        /** Optional: the candidate `answer` payloads for this template — the
         *  enumeration counterpart of validateAnswer (which stays the authority;
         *  SUBMIT_CHOICE's `enumerate` filters these through it). Small spaces
         *  (mulligan subsets, pick-one-of-N) return them all; a combinatorial
         *  space may return a representative/sampled set. Absent → this template
         *  contributes no enumerated answers (a hook-only decision surface). */
        enumerateAnswers?: (state: any, choice: any, chooserId: string) => unknown[];
    };
    /** The choice this SUBMIT targets: the head by default; any queue entry
     *  the payload names by `choiceId`, provided its template is concurrent. */
    const targetChoice = (state: GameState<any, any, any, any>, action: GameAction): PendingChoiceEntity | string => {
        const queue = (state.fields as { pending_choices?: PendingChoiceEntity[] }).pending_choices ?? [];
        const head = queue[0];
        if (!head) return 'There is no pending choice to answer.';
        const requestedId = action.payload?.choiceId as string | undefined;
        if (requestedId === undefined || requestedId === head.id) return head;
        const named = queue.find(c => c.id === requestedId);
        if (!named) return `No pending choice with id '${requestedId}'.`;
        const concurrent = (getBehaviorByTemplateId(getDsl(), named.entityId) as ChoiceHooks).concurrent === true;
        return concurrent ? named
            : `'${named.name}' is not the active decision — '${head.name}' resolves first.`;
    };
    return {
        id: 'SUBMIT_CHOICE',
        guard: (state, action) => {
            const over = gameOverError(state);
            if (over) return over;
            const choice = targetChoice(state, action);
            if (typeof choice === 'string') return choice;
            const pid = action.playerId ?? '';
            if (pid !== choice.counters?.chooser) {
                return `'${choice.name}' is '${choice.counters?.chooser}'s decision, not '${pid}'s.`;
            }
            const behavior = getBehaviorByTemplateId(getDsl(), choice.entityId) as ChoiceHooks;
            if (!behavior.resolveChoice) {
                return `Choice template '${choice.entityId}' has no resolveChoice — check the choice lift.`;
            }
            if (behavior.validateAnswer) {
                const result = behavior.validateAnswer(state, choice, action.payload?.answer, pid);
                if (result !== true) return result;
            }
            return true;
        },
        enumerate: (state, playerId) => {
            // A pending choice IS an action (SUBMIT_CHOICE); its answer space comes
            // from the template's enumerateAnswers. Over-produce across all of this
            // player's open choices — the guard above filters answerability (only
            // the head, or a concurrent template) and legality (validateAnswer).
            const queue = (state.fields as { pending_choices?: PendingChoiceEntity[] }).pending_choices ?? [];
            const out: GameAction[] = [];
            for (const choice of queue) {
                if (choice.counters?.chooser !== playerId) continue;
                const behavior = getBehaviorByTemplateId(getDsl(), choice.entityId) as ChoiceHooks;
                for (const answer of behavior.enumerateAnswers?.(state, choice, playerId) ?? []) {
                    out.push({ type: 'SUBMIT_CHOICE', playerId, payload: { choiceId: choice.id, answer } });
                }
            }
            return out;
        },
        execute: (state, action) => {
            const choice = targetChoice(state, action) as PendingChoiceEntity;
            const behavior = getBehaviorByTemplateId(getDsl(), choice.entityId) as ChoiceHooks;
            return [
                // Answering completes the interrupted resolution: in priority
                // games, response windows reopen fresh for everyone. Emitted
                // only when the game declares the counter (HS has no passes).
                ...(getDsl().counters.some(c => c.id === 'consecutive_passes')
                    ? [modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 })]
                    : []),
                removeEntity({ entityId: choice.id }),
                ...behavior.resolveChoice!(state, choice, action.payload?.answer, action.playerId!),
            ];
        },
    };
}

// ─── Game-over pattern ───────────────────────────────────────────────────────

/**
 * Rejection reason for a player action once the game has ended, or null while
 * play continues. Prepend to every player-facing guard. (Promoted from
 * identical copies in the Hearthstone and MTG DSLs.)
 */
export function gameOverError(
    state: GameState<{ game_over: boolean } & Record<string, any>, any, any, any>
): string | null {
    return state.counters.game_over ? 'The game is over.' : null;
}

/** The two halt conditions no ordinary action can clear, combined — the standard
 *  prefix for every player-facing guard (also the entire pregame/pending-choice
 *  freeze). Promoted from MTG (`haltedError`) when GA became its second consumer;
 *  before, GA inlined `gameOverError(state) ?? pendingChoiceError(state)` at each
 *  guard, risking one guard forgetting the pending-choice half of the freeze. */
export function haltedError(
    state: GameState<{ game_over: boolean } & Record<string, any>, any, any, any>
): string | null {
    return gameOverError(state) ?? pendingChoiceError(state);
}

/**
 * The win/loss latch: once the survivor set shrinks to one (or zero — a draw),
 * set `game_over` and `winner` exactly once, so the SBA sweep converges and
 * guards freeze further play. The DSL computes `survivors` (its own loss
 * conditions: life, decking, poison…); the latch encoding is the shared part —
 * promoted because the two hand-rolled copies had already drifted on the
 * draw-value encoding.
 */
export function sweepGameOver(
    state: GameState<{ game_over: boolean; winner: string } & Record<string, any>, any, any, any>,
    survivors: string[]
): GameAction[] {
    if (state.counters.game_over) {
        // Game over VOIDS pending choices (all three games — promoted from the
        // MTG settle per the two-DSL rule, retrospective G4): once a winner is
        // latched, an unanswerable choice screen soft-locks the client (its
        // submit is frozen by the game-over guard). This branch runs on the
        // settle AFTER the latch (settles cascade), so the client's next sync
        // clears the overlay.
        const pending = (state.fields as { pending_choices?: { id: string }[] }).pending_choices;
        return (pending ?? []).map(c => ({ type: 'REMOVE_ENTITY', payload: { entityId: c.id } }));
    }
    if (survivors.length > 1 || state.players.length === 0) return [];
    return [
        modifyCounter({ counterId: 'game_over', operation: 'set', value: true }),
        modifyCounter({ counterId: 'winner', operation: 'set', value: survivors[0] ?? 'draw' }),
    ];
}

// ─── Typed counter writes (compile-time counter value typing) ────────────────
//
// The engine's `modifyCounter` (src/engine/actions.ts) types the counter id but
// NOT the per-id value: only a DSL knows its id→value-type mapping (a per-player
// counter is `Record<playerId, V>`, a global is a scalar). Against the loose
// engine constructor, a relative `add` of a string into a number counter (or
// vice versa) type-checks and only blows up at RUNTIME, in the reducer's type
// guard. `typedModifyCounter<TCounters>()` closes that gap at COMPILE time: it
// returns a zero-runtime-cost passthrough to the engine constructor whose
// `value` is constrained to the counter's own scalar type. Each DSL instantiates
// one over its counters map (see e.g. mtg/writes.ts) and DSL code writes counters
// ONLY through it, never the raw engine constructor. The complementary RUNTIME
// check stays in the engine reducer — defense in depth against a dynamically
// constructed action the types can't see.

/** The scalar a counter holds: a per-player counter (`Record<playerId, V>`)
 *  unwraps to `V`; a global scalar counter is itself. */
type CounterScalar<T> = T extends Record<string, infer V> ? V : T;

/** The value a relative `add` accepts: the counter's scalar, but never a boolean
 *  or player (`string | null`) counter — `add` on those is always a bug (numbers
 *  sum, strings concatenate, spec §2.1; the engine throws otherwise). A boolean
 *  or player counter collapses to `never`, making `add` on it uncallable. */
type CounterAddValue<T, S = CounterScalar<T>> =
    [S] extends [boolean] ? never :
    [null] extends [S] ? never :
    S;

/** Discriminated `modifyCounter` payload: `set` takes the scalar (including null
 *  for a player counter, per the engine contract); `add` takes the add-value. */
type TypedModifyCounterPayload<TCounters, K extends keyof TCounters & string> =
    | { counterId: K; playerId?: string; operation: 'set'; value: CounterScalar<TCounters[K]> }
    | { counterId: K; playerId?: string; operation: 'add'; value: CounterAddValue<TCounters[K]> };

/**
 * Builds a per-DSL `modifyCounter` whose `counterId` is `keyof TCounters` AND
 * whose `value` is the scalar that counter actually holds — catching "string
 * into a number counter" (and vice versa) when DSL code is compiled. A
 * zero-runtime-cost passthrough to the engine's `modifyCounter`: the emitted
 * MODIFY_COUNTER action is byte-identical. Instantiate once per DSL
 * (`typedModifyCounter<MtgCounters>()`), export it as the DSL's `modifyCounter`.
 */
export function typedModifyCounter<TCounters>() {
    return <K extends keyof TCounters & string>(
        payload: TypedModifyCounterPayload<TCounters, K>,
        playerId?: string
    ): GameAction => modifyCounter(payload as ModifyCounterPayload, playerId);
}

// ─── Entity-id minting ───────────────────────────────────────────────────────

/**
 * The mint-from-`entity_seq` idiom, centralized: read the monotonic counter
 * once, get a `bump` action that advances it by `count`. An execute that mints
 * N entities reads `base` once and offsets locally (`base`, `base+1`, …).
 *
 * THE SIMULTANEITY LAW APPLIES (spec §4.1): two SIBLING actions in one batch
 * that both mint will read the same `base` and collide, because the first
 * mint's `bump` applies only after the second mint already executed. An effect
 * that needs several minting actions must sequence them as continuations (each
 * action enqueues the next), never as siblings.
 */
export function mintFromSeq(
    state: GameState<{ entity_seq: number } & Record<string, any>, any, any, any>,
    count: number = 1
): { base: number; bump: GameAction } {
    return {
        base: state.counters.entity_seq ?? 0,
        bump: modifyCounter({ counterId: 'entity_seq', operation: 'add', value: count }),
    };
}

/**
 * THE token-minting spine — the single owner of the goldens-sensitive token id
 * convention `token_<templateId>_<controllerId>_<base>`. Promoted from MTG's
 * `mintCreatureTokens` (mtg/utils.ts) and Hearthstone's `SUMMON_TOKEN`, which
 * had independently copied that id scheme plus the mintFromSeq → placeEntity →
 * enter-hook shape (a divergence risk on a scheme goldens depend on).
 *
 * Each game supplies `emitToken(id, index)` — the PLACE_ENTITY plus its own
 * enter/register logic for token #index — and the spine owns the one seq read,
 * the per-token id derivation, the count loop, and the single `bump` (emitted
 * FIRST, so the counter is advanced before any enter-hook in the same drain can
 * mint against it).
 *
 * COLLISION-PROOFING (spec §4.1a). The id is derived from the `entity_seq`
 * SNAPSHOT (`base`), so two SIBLING mints computed against ONE snapshot — two
 * different cards minting the SAME token template off one event, or one card's
 * trigger firing several times in a settle batch — would read the same `base`
 * and collide at PLACE_ENTITY (the duplicate-id throw) once each replays in its
 * own dispatch. `opts.uniq` closes that BY CONSTRUCTION: a reflexive-trigger
 * mint passes its firing ordinal (`collectTriggerFirings` hands each firing a
 * distinct `index` within a pass), which is APPENDED beyond the base scheme, so
 * sibling ids can never coincide. A LONE mint (an ability/spell resolution or an
 * ETB replacement — each its own dispatch with a fresh seq) passes no `uniq` and
 * keeps the EXACT historical scheme, so single-mint ids are untouched.
 */
export function mintTokens<
    TCounters extends { entity_seq: number } & Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    templateId: string,
    controllerId: string,
    count: number,
    emitToken: (id: string, index: number) => GameAction[],
    opts: { uniq?: string | number } = {}
): GameAction[] {
    const { base, bump } = mintFromSeq(state, count);
    const suffix = opts.uniq !== undefined ? `_${opts.uniq}` : '';
    const actions: GameAction[] = [bump];
    for (let i = 0; i < count; i++) {
        actions.push(...emitToken(`token_${templateId}_${controllerId}_${base + i}${suffix}`, i));
    }
    return actions;
}

// ─── Top-of-deck draw ────────────────────────────────────────────────────────

/** How {@link drawTopCard} behaves at the edges. */
export interface DrawSpec {
    /** Actions when the library is empty (Hearthstone: fatigue; MTG: the
     *  `decked` loss latch). Runs INSTEAD of a move. */
    onEmpty: (playerId: string) => GameAction[];
    /** Hand-size cap with an overflow destination ("burn"): when the hand is
     *  at/over `maxHandSize`, the drawn card goes to `overflowField` instead.
     *  Omit both for no cap. */
    maxHandSize?: number;
    overflowField?: string;
    /** Field ids; default 'deck'/'hand'. */
    deckField?: string;
    handField?: string;
}

/**
 * Draw ONE card: move the top of `playerId`'s library to their hand (or the
 * overflow destination, or run `onEmpty`). Deliberately single-card — "draw N"
 * must be a continuation CHAIN, not N sibling draws: siblings all read the same
 * top card (the simultaneity law, spec §4.1). The DSL's DRAW_CARD action does:
 *
 *   const count = (payload.count as number) ?? 1;
 *   const actions = drawTopCard(state, playerId, SPEC);
 *   if (count > 1) actions.push({ type: 'DRAW_CARD', payload: { playerId, count: count - 1 } });
 *   return actions;
 *
 * so each subsequent draw executes against the state the previous one already
 * changed. (Promoted from near-identical Hearthstone/MTG draws — both had the
 * sibling-draw bug latent; Hearthstone's Arcane Intellect hit it.)
 */
export function drawTopCard(
    state: GameState<any, any, any, any>,
    playerId: string,
    spec: DrawSpec
): GameAction[] {
    const deckField = spec.deckField ?? 'deck';
    const handField = spec.handField ?? 'hand';
    const deck: { id: string }[] = (state.fields as Record<string, any>)[deckField]?.[playerId] ?? [];
    const top = deck[0];
    if (!top) return spec.onEmpty(playerId);

    const hand: unknown[] = (state.fields as Record<string, any>)[handField]?.[playerId] ?? [];
    const burn = spec.maxHandSize !== undefined && spec.overflowField !== undefined
        && hand.length >= spec.maxHandSize;
    return [moveEntity({ entityId: top.id, toField: burn ? spec.overflowField! : handField, toPlayerId: playerId })];
}

interface PriorityCounters {
    consecutive_passes: number;
    priority: string | null;
}

/**
 * Creates a standard priority-based phase definition (shouldAdvance + onEnter).
 * Used by games like MTG and Grand Archive where all players must pass priority
 * before advancing to the next phase.
 */
export function createPriorityPhase<
    TCounters extends PriorityCounters,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(): Pick<import('../engine/types.js').PhaseDefinition<TCounters, TFields, TCardDef, TEntityDef>, 'shouldAdvance' | 'onEnter'> {
    return {
        shouldAdvance: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>) =>
            (state.counters.consecutive_passes ?? 0) >= state.players.length,
        onEnter: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>) => {
            return [
                modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                modifyCounter({ counterId: 'priority', operation: 'set', value: state.turnState.activePlayerId })
            ];
        },
    };
}

/**
 * Creates a standard EXCHANGE_PRIORITY game action definition.
 * Validates the acting player holds priority, increments the consecutive pass counter,
 * and advances priority to the next player.
 */
export function createPriorityAction<
    TCounters extends PriorityCounters,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(): GameActionDefinition<TCounters, TFields, TCardDef, TEntityDef> {
    return {
        id: 'EXCHANGE_PRIORITY',
        guard: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, action: GameAction) => {
            if (action.playerId !== state.counters.priority) {
                return `Player '${action.playerId}' does not have priority (current: '${state.counters.priority}')`;
            }
            return true;
        },
        execute: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, action: GameAction) => {
            const numPlayers = state.players.length;
            const currentPasses = state.counters.consecutive_passes ?? 0;
            const currentPriority = state.counters.priority;

            const actions: GameAction[] = [
                modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: currentPasses + 1 })
            ];

            if (currentPriority) {
                const currentIndex = state.players.indexOf(currentPriority);
                const nextIndex = (currentIndex + 1) % numPlayers;
                const nextPlayer = state.players[nextIndex]!;
                actions.push(modifyCounter({ counterId: 'priority', operation: 'set', value: nextPlayer }));
            }

            return actions;
        },
    };
}

/** Options for {@link createStackPriorityAction}. */
export interface StackPriorityOptions<
    TCounters extends PriorityCounters & { game_over: boolean },
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
> {
    /** Field name of the ordered stack zone (both games use `'stack'`). */
    stackField: keyof TFields & string;
    /** The EXACT action enqueued to resolve the top of the stack when every
     *  player has passed over a non-empty stack. Passed verbatim so each game's
     *  action SHAPE is preserved byte-for-byte (MTG uses
     *  `{ type, payload: {} }`, GA uses `{ type }`). */
    resolveTopAction: GameAction;
    /** Guard prefix run before the priority-ownership check; a non-null string
     *  rejects. Defaults to {@link haltedError} (the game-over + pending-choice
     *  freeze both games share). */
    preGuard?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>) => string | null | undefined;
    /** Message when the actor doesn't hold priority. Defaults to MTG's wording
     *  (`… does not have priority (current: '…')`); GA overrides with its
     *  "Opportunity" phrasing. */
    noPriorityMessage?: (playerId: string | undefined, current: string | null) => string;
}

/**
 * Creates a STACK-AWARE EXCHANGE_PRIORITY game action — `createPriorityAction`
 * plus the stack resolution loop. When every player passes in succession:
 *   - over a NON-EMPTY stack ⇒ reset the pass count, hand priority back to the
 *     active player, and enqueue the game's resolve-top action (CR 117.3b/608);
 *   - over an EMPTY stack ⇒ fall through to the plain pass/rotate, letting the
 *     pass count stand so `createPriorityPhase.shouldAdvance` moves the phase.
 * Any non-final pass also falls through to the plain pass/rotate. The game
 * supplies its stack field name, its resolve-top action shape, and (optionally)
 * its guard prefix and no-priority message. Promoted from MTG's hand-wrapped
 * `EXCHANGE_PRIORITY` (mtg/actions.ts) when GA re-derived the identical loop.
 */
export function createStackPriorityAction<
    TCounters extends PriorityCounters & { game_over: boolean },
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    options: StackPriorityOptions<TCounters, TFields, TCardDef, TEntityDef>
): GameActionDefinition<TCounters, TFields, TCardDef, TEntityDef> {
    const base = createPriorityAction<TCounters, TFields, TCardDef, TEntityDef>();
    const preGuard = options.preGuard ?? haltedError;
    return {
        id: 'EXCHANGE_PRIORITY',
        guard: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, action: GameAction) => {
            const halt = preGuard(state);
            if (halt) return halt;
            if (action.playerId !== state.counters.priority) {
                return options.noPriorityMessage
                    ? options.noPriorityMessage(action.playerId, state.counters.priority)
                    : `Player '${action.playerId}' does not have priority (current: '${state.counters.priority}')`;
            }
            return true;
        },
        execute: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, action: GameAction) => {
            const numPlayers = state.players.length;
            const passes = (state.counters.consecutive_passes ?? 0) + 1;

            if (passes >= numPlayers && (state.fields as Record<string, any>)[options.stackField].length > 0) {
                return [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                    modifyCounter({ counterId: 'priority', operation: 'set', value: state.turnState.activePlayerId }),
                    options.resolveTopAction,
                ];
            }

            // Empty stack (or not yet all-passed): the plain pass/rotate.
            return base.execute!(state, action);
        },
    };
}

// ─── Damage pipeline (request vs. dealt) ───────────────────────────────────────
//
// Damage is two actions (spec §7): DAMAGE_TARGET is the replaceable *request*
// (where prevention/replacement effects intercept — the Divine Shield / GA
// "prevent the next N damage" seam), and DAMAGE_DEALT is the confirmed *hit* that
// triggers observe. DAMAGE_TARGET is fully generic here; how a hit lands (player
// life, marked creature damage, a unit's damage counter) is game-specific, so it
// is delegated to `applyDamageDealt`. Promoted from the MTG DSL when GA combat
// became its second consumer — a new game wires damage in one factory call.

/**
 * Builds the shared DAMAGE_TARGET → DAMAGE_DEALT action pair for a DSL.
 * `applyDamageDealt(state, targetId, amount, sourceId?)` returns the actions that
 * actually apply a confirmed hit (RELATIVE writes, so batched hits stack per the
 * simultaneity law). Both actions are internal-only.
 */
export function createDamageActions<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    applyDamageDealt: (
        state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
        targetId: string,
        amount: number,
        sourceId: string | undefined,
    ) => GameAction[],
): Record<'DAMAGE_TARGET' | 'DAMAGE_DEALT', GameActionDefinition<TCounters, TFields, TCardDef, TEntityDef>> {
    return {
        DAMAGE_TARGET: {
            id: 'DAMAGE_TARGET',
            guard: internalOnly,
            execute: (state, action) => {
                const { targetId, amount, sourceId, combat } = action.payload as { targetId: string; amount: number; sourceId?: string; combat?: boolean };
                if (amount <= 0) return [];
                // A vanished target (raced away by an earlier hit in the batch) is a no-op.
                if (!state.players.includes(targetId) && !findEntity(state, targetId)) return [];
                return [{ type: 'DAMAGE_DEALT', payload: { targetId, amount, ...(sourceId !== undefined ? { sourceId } : {}), ...(combat === true ? { combat: true } : {}) } }];
            },
        },
        DAMAGE_DEALT: {
            id: 'DAMAGE_DEALT',
            guard: internalOnly,
            execute: (state, action) => {
                const { targetId, amount, sourceId } = action.payload as { targetId: string; amount: number; sourceId?: string };
                return applyDamageDealt(state, targetId, amount, sourceId);
            },
        },
    };
}

/**
 * Per-kind behavior the effect patterns understand, keyed by `Effect.key` on a
 * card definition. Modifiers carry stat hooks (in the DSL's own `modifiers` map,
 * e.g. `calculateAttack`); triggers carry `on`/`handle`. Both may carry `isExpired`.
 * `sweepEffects`/`fireTriggers` only need the union of lifecycle-relevant hooks.
 */
interface EffectBehavior {
    /** Trigger only: action type(s) to react to. Omit to see every recent action. */
    on?: string | string[];
    /**
     * Trigger only: the effect. Called once per matching action, with the source
     * entity instance (`self`), the matched action, that action's index within
     * the batch (useful for minting unique ids when one batch fires it
     * repeatedly), and THE FIRING'S OWN effect row (`effect`). The last is
     * load-bearing for PLAYER-anchored delayed triggers (Mana Drain's drain_gift,
     * Voice of Victory's demobilize): two such rows share the same anchor id
     * (the player), so a handle that re-finds "its" row by
     * `sourceInstanceId === self.id` grabs the FIRST row for BOTH firings. Read
     * `effect` instead of `.find(...)` to act on the exact row of this firing.
     */
    handle?: (state: any, self: any, action: GameAction, index: number, effect: Effect) => GameAction[];
    /** When true, the effect has expired and should be swept (e.g. source left play). */
    isExpired?: (state: any, effect: Effect) => boolean;
    /** Trigger only: fire even when the source is outside the live zones —
     *  the LOOK-BACK rule (CR 603.10a) for dies-style triggers: "whenever a
     *  creature dies" must fire from the graveyard for the very batch that
     *  killed its source. The liveness sweep still removes the effect in the
     *  same settle pass, so it gets exactly one posthumous firing window. */
    looksBack?: boolean;
    /** When true, this effect stays live in the `inheritedFields` zones (see
     *  EffectLifecycleOptions) — an INHERITED ability that persists while its anchor
     *  sits in a kept zone (GA lineage), not just while it's in play. */
    inherited?: boolean;
    /** Trigger only: the "one or more" rule (CR 603.2a) — this ability triggers
     *  ONCE per batch of matching events, not once per event. A normal trigger
     *  fires per matching action; a coalescing one fires at most once per settle
     *  batch, and its `handle` receives the FIRST matching action with
     *  `payload.coalescedCount` (how many matched) and `payload.coalescedActions`
     *  (the whole matched set) injected — so "put two Spirits" ignores both,
     *  "do that many" reads the count, and a trigger with a per-item condition
     *  ("permanent cards into YOUR graveyard", "cards YOU discard") filters
     *  `coalescedActions` itself (the first action alone can't answer it when a
     *  batch mixes players or card types). One settle batch = one MTG event
     *  (separate resolutions settle separately). */
    coalesceBatch?: boolean;
    /** Modifier only (auras): does this effect apply to `target`? Absent on a
     *  targeted modifier (whose `targetId` selects directly). */
    matchTarget?: (state: any, source: any, target: any) => boolean;
    /** Modifier stat hooks (e.g. calculateAttack / calculatePower) live alongside
     *  these lifecycle fields, addressed by name via `foldStatModifiers`. */
    [hook: string]: unknown;
}

/** Look up an effect's per-kind behavior from its source card (modifier vs trigger map). */
function effectBehaviorOf<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string; modifiers?: Record<string, EffectBehavior>; triggers?: Record<string, EffectBehavior> },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    effect: Effect
): EffectBehavior | undefined {
    if (!dsl.cards?.[effect.sourceTemplateId]) return undefined;
    const behavior = getBehaviorByTemplateId(dsl, effect.sourceTemplateId);
    if (effect.kind === 'modifier') return behavior.modifiers?.[effect.key];
    if (effect.kind === 'trigger') return behavior.triggers?.[effect.key];
    // 'replacement' behaviors live in a per-game REGISTRY, not on cards (they
    // are disembodied — many cards grant the same shield), so there is no
    // card-hosted lifecycle for them: their lifetime is governed entirely by
    // the liveness/dangling check in sweepEffects.
    return undefined;
}

/**
 * Options shared by the effect-lifecycle consumers.
 *
 * `liveFields`: the zones in which an effect's anchor entity counts as IN PLAY
 * (e.g. Hearthstone: battlefield/hero/weapon; MTG: battlefield/stack). When
 * provided, an effect whose anchor sits anywhere else — a graveyard, an exile
 * zone — is DANGLING even though `findEntity` can still see it there, and a
 * trigger whose source left play never fires. Without it, "exists anywhere"
 * counts as alive, which made every card author individually responsible for
 * an `isExpired` hook and leaked effects for entities that died (the Divine
 * Shield / Frothing Berserker leak class).
 */
export interface EffectLifecycleOptions {
    liveFields?: string[];
    /** Anchor ids that are ALWAYS alive — player ids, for player-anchored
     *  effects (turn-scoped permissions like Yawgmoth's Will, future real
     *  emblems). Such effects expire by their own bookkeeping (turn stamps in
     *  Effect.counters swept by a phase), never by the liveness sweep. */
    alwaysLiveAnchors?: string[];
    /** Zones where an effect flagged `inherited: true` in its behavior stays live
     *  even though the zone is NOT in `liveFields` — for effects that persist while
     *  their anchor sits in a "kept" zone rather than in play (Grand Archive's
     *  lineage: a passed-level champion's inherited ability keeps firing). Only
     *  inherited-flagged effects benefit; every other effect there is still dangling. */
    inheritedFields?: string[];
}

/**
 * State-based sweep of expired/dangling effects — one pattern covering both
 * modifiers and triggers now that they share `state.effects`. Call it from
 * `onStateSettled` and enqueue the returned actions.
 *
 * An effect is removed when it is *dangling* — a modifier whose single target has
 * left play, or a trigger whose source has left play (their lifetimes attach to
 * different anchors, which is why the check is kind-aware) — or when the source
 * card's per-kind `isExpired` hook returns true (e.g. "source left the battlefield").
 *
 * This lives in the DSL layer, not the engine: the engine core is intentionally
 * unaware of what an effect *means* or *when it expires* — it owns only the store
 * and the add/remove/reorder reducers.
 */
export function sweepEffects<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string; modifiers?: Record<string, EffectBehavior>; triggers?: Record<string, EffectBehavior> },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    opts?: EffectLifecycleOptions
): GameAction[] {
    if (!state.effects) return [];

    // An anchor is alive when it exists AND (if liveFields is declared) sits in
    // a live zone — a dead minion findable in the graveyard is NOT alive.
    const anchorAlive = (entityId: string, eff: Effect): boolean => {
        if (opts?.alwaysLiveAnchors?.includes(entityId)) return true;
        const loc = findEntity(state, entityId);
        if (!loc) return false;
        if (!opts?.liveFields || opts.liveFields.includes(loc.fieldName)) return true;
        // An inherited-flagged effect stays alive in the declared inherited zones
        // (GA lineage) even outside the normal live zones.
        return opts.inheritedFields?.includes(loc.fieldName) === true
            && effectBehaviorOf(dsl, eff)?.inherited === true;
    };

    const actions: GameAction[] = [];
    // Sweep in (order, registration index) — the same resolution ordering triggers
    // and replacements use. (An earlier lexical instanceId sort put `card_10`
    // before `card_3`; removals commute so it never misbehaved, but the moment
    // removal order becomes observable — leave-play triggers — it would have.)
    const sorted = state.effects
        .map((eff, regIndex) => ({ eff, regIndex }))
        .sort((a, b) => a.eff.order !== b.eff.order ? a.eff.order - b.eff.order : a.regIndex - b.regIndex)
        .map(({ eff }) => eff);

    for (const eff of sorted) {
        // Dangling check — kind-aware, because effects attach their lifetime to
        // different anchors: a modifier or replacement lives with its TARGET (a
        // buff/shield on a minion ends when that minion leaves play, even if the
        // granting source is long gone; an aura with no targetId falls back to
        // its source), a trigger lives with its SOURCE.
        const anchor = eff.kind === 'trigger'
            ? eff.sourceInstanceId
            : (eff.targetId ?? eff.sourceInstanceId);
        if (!anchorAlive(anchor, eff)) {
            actions.push(removeEffect({ instanceId: eff.instanceId }));
            continue;
        }

        // Otherwise consult the source card's per-kind expiry hook.
        if (effectBehaviorOf(dsl, eff)?.isExpired?.(state, eff)) {
            actions.push(removeEffect({ instanceId: eff.instanceId }));
        }
    }

    return actions;
}

/**
 * Fires event-keyed triggered abilities — the *push* consumer of the effect store
 * (the counterpart to reading modifiers, which is *pull*). Call it from
 * `onStateSettled`, passing that hook's `recentActions` (the actions resolved
 * since it last ran), and enqueue the returned actions.
 *
 * Triggers (effects of `kind === 'trigger'`) fire in resolution order: sorted by
 * `order`, ties broken by registration order (position in `state.effects`, i.e. a
 * timestamp). For Hearthstone every trigger shares `order === 0`, so the tiebreak
 * gives play order; games that order triggers explicitly (MTG APNAP) set `order`
 * or adjust it via `setEffectOrder` before firing. For each live, non-expired
 * trigger, its `handle` runs once per recent action matching its `on` filter.
 *
 * INVARIANT: triggers observe only actions that actually EXECUTED. The delta is a
 * journal of attempts — it also contains replaced actions (a shield-prevented
 * DAMAGE_TARGET) and guard-fizzled actions, marked via `meta` — and those are
 * filtered out here ({@link actionExecuted}): "whenever X happens" means happened.
 * A replacement that should itself be observable (a "whenever damage is prevented"
 * card) emits a semantic event action in its replacement list; triggers key on
 * that through this same path, with a curated payload, instead of observing the
 * unexecuted attempt.
 *
 * Expired/dangling triggers are skipped here (never fired) and removed by
 * {@link sweepEffects}; run both from `onStateSettled`.
 */
/** One trigger firing: an effect that matched a recent action, with its
 *  handle's output computed AT FIRE TIME (the correct look-back state) and the
 *  controller of its source — the inputs an ordering policy (APNAP, player
 *  choice) needs without re-running anything. */
export interface TriggerFiring {
    effect: Effect;
    /** Controller of the trigger source at fire time (the zone's partition
     *  owner; null for global-zone sources). */
    controllerId: string | null;
    /** The handle's actions — enqueue them to realize this firing. */
    actions: GameAction[];
}

// ─── APNAP trigger ordering (shared) ───────────────────────────────────────────
//
// When several triggers fire simultaneously they're placed in APNAP order (active
// player's first), and a player with 2+ of their own gets to order those (MTG rule;
// GA's "turn player selects first"). This is load-bearing for the simultaneity law.
// The skeleton is identical across MTG and GA; the two legitimate divergences are
// injected as policy: how the choice is posted (each DSL binds postChoice to its own
// dsl) and what runs after the last step (GA opens its response window; MTG does not).

/** One APNAP step: a controller and the action-groups for each of its
 *  simultaneously-fired triggers (one group per firing — for GA a stack mint, for
 *  MTG the firing's replay actions; treated opaquely here). */
export interface ApnapStep { controller: string; groups: GameAction[][]; }

/** The per-DSL policy for {@link emitApnapTriggerSteps} / {@link createOrderTriggersChoice}. */
export interface ApnapTriggerPolicy {
    /** Post the DSL's `order_triggers` choice (bound to its dsl), carrying the
     *  ordering groups + the remaining steps for the continuation. */
    postOrderChoice: (
        state: GameState<any, any, any, any>,
        chooser: string,
        groups: GameAction[][],
        rest: ApnapStep[],
    ) => GameAction[];
    /** Runs after the final step is emitted (GA: open the response window; MTG: []). */
    finalize?: (state: GameState<any, any, any, any>) => GameAction[];
}

/** Emit per-controller trigger groups in APNAP order. A step with a single group is
 *  emitted directly; a step whose controller owns ≥2 groups pauses on the DSL's
 *  `order_triggers` choice, and the remaining steps ride its continuation. Pushing in
 *  APNAP order onto a LIFO stack puts the active player's on first (resolving last). */
export function emitApnapTriggerSteps(
    state: GameState<any, any, any, any>,
    steps: ApnapStep[],
    policy: ApnapTriggerPolicy,
): GameAction[] {
    const out: GameAction[] = [];
    for (let i = 0; i < steps.length; i++) {
        if (steps[i]!.groups.length <= 1) {
            out.push(...steps[i]!.groups.flat());
            continue;
        }
        out.push(...policy.postOrderChoice(state, steps[i]!.controller, steps[i]!.groups, steps.slice(i + 1)));
        return out; // the order_triggers continuation emits `rest` (and finalizes)
    }
    out.push(...(policy.finalize?.(state) ?? []));
    return out;
}

/** The `order_triggers` choice body (validateAnswer + resolveChoice) for a DSL — the
 *  turn-structure choice by which a player orders their OWN simultaneous triggers.
 *  `order[k]` is the group to place k-th (first placed sits deepest, resolves last).
 *  Spread onto a `{ id, name, type: 'choice' }` template in each DSL's card map. */
export function createOrderTriggersChoice(policy: ApnapTriggerPolicy): {
    validateAnswer: (state: any, choice: any, answer: unknown) => true | string;
    resolveChoice: (state: any, choice: any, answer: unknown) => GameAction[];
    enumerateAnswers: (state: any, choice: any, chooserId: string) => unknown[];
} {
    return {
        // The candidate `{ order: <permutation> }` answers, so offer-driven
        // consumers (client, greedy sims) get a legal SUBMIT_CHOICE. The generic
        // per-DSL choice fallback keys `order` on `counters.cards`/`n`, which this
        // template lacks (it carries `groups`), so without an authored hook it
        // surfaces ZERO legal answers — a purely enumeration-driven stall whenever
        // one player controls 2+ simultaneous triggers (validateAnswer still
        // accepts a directly dispatched permutation, so it's not a totality-law
        // deadlock). Every returned answer is a genuine permutation of 0..N-1, so
        // all pass validateAnswer. Bounded: full permutations for N ≤ 4 (≤ 24),
        // identity + a single rotation beyond (the factorial explosion isn't worth
        // enumerating, and any legal offer unsticks the consumer).
        enumerateAnswers: (_state, choice, _chooserId) => {
            const groups = JSON.parse(choice.counters!.groups as string) as unknown[];
            const n = groups.length;
            const identity = Array.from({ length: n }, (_, i) => i);
            if (n <= 1) return [{ order: identity }];
            if (n <= 4) {
                const perms: number[][] = [];
                const permute = (prefix: number[], rest: number[]): void => {
                    if (rest.length === 0) { perms.push(prefix); return; }
                    for (let i = 0; i < rest.length; i++) {
                        permute([...prefix, rest[i]!], [...rest.slice(0, i), ...rest.slice(i + 1)]);
                    }
                };
                permute([], identity);
                return perms.map(order => ({ order }));
            }
            // N ≥ 5: identity plus one rotation (both legal permutations).
            return [{ order: identity }, { order: [...identity.slice(1), identity[0]!] }];
        },
        validateAnswer: (_state, choice, answer) => {
            const groups = JSON.parse(choice.counters!.groups as string) as unknown[];
            const order = (answer as { order?: unknown } | undefined)?.order;
            if (!Array.isArray(order) || order.length !== groups.length
                || [...order].sort((a, b) => a - b).join(',') !== groups.map((_, i) => i).join(',')) {
                return `Answer must be { order: <permutation of 0..${groups.length - 1}> } (first-listed goes on the stack first, resolving last).`;
            }
            return true;
        },
        resolveChoice: (state, choice, answer) => {
            const groups = JSON.parse(choice.counters!.groups as string) as GameAction[][];
            const rest = JSON.parse(choice.counters!.rest as string) as ApnapStep[];
            const out = (answer as { order: number[] }).order.flatMap(i => groups[i]!);
            out.push(...emitApnapTriggerSteps(state, rest, policy));
            return out;
        },
    };
}

/**
 * The trigger COLLECTOR: computes every firing this settle pass without
 * enqueueing anything, so the DSL can apply an ordering policy (MTG's APNAP +
 * player-chosen order) before the actions land. `fireTriggers` is the
 * order-as-collected flattening for games without such a policy.
 *
 * The handle's `index` argument is a per-pass FIRING counter (unique per
 * firing), not the recent-action position — its documented job is
 * disambiguating minted ids within one batch, and two triggers firing on the
 * SAME action used to receive equal indices, a latent id-collision.
 */
export function collectTriggerFirings<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string; modifiers?: Record<string, EffectBehavior>; triggers?: Record<string, EffectBehavior> },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    recentActions: GameAction[],
    opts?: EffectLifecycleOptions
): TriggerFiring[] {
    if (!state.effects || recentActions.length === 0) return [];

    const firings: TriggerFiring[] = [];
    let firingIndex = 0;
    const triggers = state.effects
        .map((eff, regIndex) => ({ eff, regIndex }))
        .filter(({ eff }) => eff.kind === 'trigger')
        .sort((a, b) => a.eff.order !== b.eff.order ? a.eff.order - b.eff.order : a.regIndex - b.regIndex);

    for (const { eff } of triggers) {
        const logic = effectBehaviorOf(dsl, eff);
        if (!logic?.handle) continue;

        // Don't fire an expired trigger (its source left play). sweepEffects removes it.
        if (logic.isExpired?.(state, eff)) continue;

        const sourceLoc = findEntity(state, eff.sourceInstanceId);
        let selfEntity: HydratedEntity<TCardDef | TEntityDef>;
        let controllerId: string | null;
        if (sourceLoc) {
            // Liveness zones: a source that only survives in a non-live zone (a
            // graveyard) must not keep triggering — safe by default — EXCEPT for
            // look-back triggers, which get this one posthumous pass before the
            // sweep (computed in the same settle) removes them.
            if (opts?.liveFields && !logic.looksBack && !opts.liveFields.includes(sourceLoc.fieldName)
                && !(opts.inheritedFields?.includes(sourceLoc.fieldName) && logic.inherited)) continue;
            selfEntity = sourceLoc.entity;
            controllerId = sourceLoc.playerId ?? null;
        } else if (opts?.alwaysLiveAnchors?.includes(eff.sourceInstanceId)) {
            // A PLAYER-anchored row (MTG's monarch machinery): the sweep
            // already honors always-live anchors — firing must too, or the
            // seam is asymmetric. The handle receives a synthetic self
            // ({ id: playerId }) and must not read entity fields off it.
            selfEntity = { id: eff.sourceInstanceId } as HydratedEntity<TCardDef | TEntityDef>;
            controllerId = eff.sourceInstanceId;
        } else {
            continue;
        }

        const onList = logic.on === undefined ? undefined : (Array.isArray(logic.on) ? logic.on : [logic.on]);
        // Attempts that never executed (replaced / fizzled) are journal entries,
        // not events — triggers must not fire on them.
        const matched = recentActions.filter(r =>
            actionExecuted(r) && (!onList || onList.includes(r.type)));

        if (logic.coalesceBatch) {
            // The "one or more" rule (CR 603.2a): fire ONCE for the whole batch,
            // handing the first matching action + a `coalescedCount`.
            if (matched.length === 0) continue;
            const head = matched[0]!;
            const coalesced = { ...head, payload: { ...(head.payload ?? {}), coalescedCount: matched.length, coalescedActions: matched } } as GameAction;
            const actions = logic.handle(state, selfEntity, coalesced, firingIndex, eff);
            if (actions.length > 0) { firings.push({ effect: eff, controllerId, actions }); firingIndex++; }
            continue;
        }

        for (const recent of matched) {
            const actions = logic.handle(state, selfEntity, recent, firingIndex, eff);
            if (actions.length === 0) continue;
            firings.push({ effect: eff, controllerId, actions });
            firingIndex++;
        }
    }
    return firings;
}

/** Fire event-keyed triggers in collected order — see collectTriggerFirings
 *  for the ordering-policy variant. */
export function fireTriggers<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string; modifiers?: Record<string, EffectBehavior>; triggers?: Record<string, EffectBehavior> },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    recentActions: GameAction[],
    opts?: EffectLifecycleOptions
): GameAction[] {
    return collectTriggerFirings(dsl, state, recentActions, opts).flatMap(f => f.actions);
}

/**
 * The standard `onStateSettled` prelude: sweep expired/dangling effects, then
 * fire event-keyed triggers off the recent actions — in that order, under one
 * set of lifecycle options. Promoted so "forgot to sweep before firing" (or
 * forgot the liveness zones on one of the two) is structurally impossible.
 */
export function settleEffects<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string; modifiers?: Record<string, EffectBehavior>; triggers?: Record<string, EffectBehavior> },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    recentActions: GameAction[],
    opts?: EffectLifecycleOptions
): GameAction[] {
    return [
        ...sweepEffects(dsl, state, opts),
        ...fireTriggers(dsl, state, recentActions, opts),
    ];
}

/**
 * Does this `kind: 'modifier'` effect apply to `cardInstance`? Targeted via
 * `targetId`, or — for auras (no targetId) — via the source behavior's
 * `matchTarget`. ONE applicability rulebook shared by every modifier consumer
 * (the stat fold, keyword folds, cost folds) — a divergence between consumers
 * would make an aura buff a creature the keyword fold doesn't see.
 */
export function modifierAppliesTo<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string; modifiers?: Record<string, EffectBehavior>; triggers?: Record<string, EffectBehavior> },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    mod: Effect,
    cardInstance: { id: string; entityId: string }
): boolean {
    if (mod.kind !== 'modifier') return false;
    if (mod.targetId === cardInstance.id) return true;
    if (mod.targetId === undefined && dsl.cards?.[mod.sourceTemplateId]) {
        const source = { id: mod.sourceInstanceId, entityId: mod.sourceTemplateId };
        const logic = getBehaviorByTemplateId(dsl, mod.sourceTemplateId).modifiers?.[mod.key];
        return logic?.matchTarget?.(state, source, cardInstance) ?? false;
    }
    return false;
}

/**
 * The *pull* consumer of the effect store: folds every applicable modifier
 * (`kind: 'modifier'`) over a base stat value. A modifier applies when its
 * `targetId` is the card, or — for auras (no targetId) — when its source card's
 * `matchTarget` selects the card. Application order is `(order, registration
 * index)`, the same resolution ordering triggers and replacements use. `hook`
 * names the stat function on the source card's modifier entry (Hearthstone:
 * 'calculateAttack'/'calculateHealth'; MTG: 'calculatePower'/'calculateToughness')
 * — each game keeps its own stat vocabulary; the fold is the shared machinery.
 *
 * Promoted from the Hearthstone DSL once MTG became its second consumer.
 */
export function foldStatModifiers<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string; modifiers?: Record<string, EffectBehavior>; triggers?: Record<string, EffectBehavior> },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    cardInstance: { id: string; entityId: string },
    base: number,
    hook: string
): number {
    const modLogicOf = (mod: Effect) =>
        dsl.cards?.[mod.sourceTemplateId]
            ? getBehaviorByTemplateId(dsl, mod.sourceTemplateId).modifiers?.[mod.key]
            : undefined;

    const applicable = (state.effects ?? []).filter(mod => modifierAppliesTo(dsl, state, mod, cardInstance));

    applicable
        .map((mod, index) => ({ mod, index }))
        .sort((a, b) => a.mod.order !== b.mod.order ? a.mod.order - b.mod.order : a.index - b.index)
        .forEach(({ mod }) => {
            const fn = modLogicOf(mod)?.[hook];
            // The effect row rides along LAST so magnitude-carrying effects
            // (Effect.counters) can read their own parameters. Existing
            // three-arg hooks simply ignore it.
            if (typeof fn === 'function') base = fn(base, state, cardInstance, mod);
        });

    // No clamp here — clamping is the CONSUMER's business, applied after any
    // post-fold layers (MTG adds +1/+1 counters AFTER the fold; clamping
    // mid-pipeline turned a -3/-3 on a countered 1/1 into 2 power).
    return base;
}

/** One continuous modifier a DSL's modifier-policy elects to register on entry.
 *  `targetSelf` true anchors it to the source (a self-buff, e.g. Tempest Djinn);
 *  false registers it untargeted — an aura whose beneficiaries are selected live
 *  by `matchTarget`. */
export interface RegisteredModifier { key: string; targetSelf: boolean; }

/**
 * The instance-entry effect registrar: writes a template's declared triggered
 * abilities — and, per the DSL's modifier policy, its continuous modifiers —
 * into the effect store as an instance enters a live zone. Promoted (two-DSL
 * rule → all three) from GA `registerEntityEffects`, MTG `registerPrintedAbilities`,
 * and HS's minion/token resolvePlay, which were the same loop.
 *
 * The TRIGGER half is universal: every key in `behavior.triggers` anchors a
 * trigger to the source instance. The MODIFIER half is POLICY — games disagree
 * on which declared modifiers auto-register and whether each targets self or acts
 * as an untargeted aura — so it is supplied by `modifierPolicy` (omit for
 * triggers only):
 *   - HS: omit it (modifiers are added explicitly by battlecries, not on entry).
 *   - GA: every `modifiers` key as an untargeted aura.
 *   - MTG: only `staticAbilities` keys, self-targeted unless flagged `aura`.
 *
 * Both entry paths of a game (cast + minted token) MUST route through here so a
 * token can never arrive with its declared effects silently inert.
 */
export function registerEntityEffects<TBehavior extends { triggers?: Record<string, unknown> }>(
    instanceId: string,
    templateId: string,
    behavior: TBehavior,
    modifierPolicy?: (behavior: TBehavior) => RegisteredModifier[]
): GameAction[] {
    const actions: GameAction[] = [];
    for (const [triggerKey, def] of Object.entries(behavior.triggers ?? {})) {
        // dynamicOnly triggers are DECLARED on the card (their behavior must
        // be key-addressable) but registered by an effect at its own moment,
        // onto ITS chosen anchor — never auto-registered at entry (Sneak
        // Attack's doom rides the sneaked creature, not the enchantment).
        if ((def as { dynamicOnly?: boolean })?.dynamicOnly) continue;
        actions.push(addTrigger({ trigger: {
            instanceId: `${triggerKey}_${instanceId}`,
            sourceInstanceId: instanceId,
            sourceTemplateId: templateId,
            triggerKey,
        } }));
    }
    for (const { key, targetSelf } of modifierPolicy?.(behavior) ?? []) {
        actions.push(addModifier({ modifier: {
            instanceId: `${key}_${instanceId}`,
            sourceInstanceId: instanceId,
            sourceTemplateId: templateId,
            modifierKey: key,
            layer: 0,
            ...(targetSelf ? { targetId: instanceId } : {}),
        } }));
    }
    return actions;
}

/**
 * Behavior of a replacement effect (Divine Shield, "prevent the next damage", …).
 * Keyed by `Effect.key` in a per-game replacement registry rather than living on a
 * card, because replacement effects are disembodied — many different cards grant the
 * same Divine Shield, so its logic can't hang off any one card's definition.
 */
export interface ReplacementBehavior<
    TCounters extends Record<string, any> = any,
    TFields extends Record<string, any> = any,
    TCardDef extends { id: string } = any,
    TEntityDef extends { id: string } = any
> {
    /**
     * Decide whether *this* effect instance replaces `action`. Return `null` to
     * decline (the next replacement effect, then the action itself, get their turn),
     * or the actions to run in its place. A one-shot replacement (like a shield)
     * removes itself here; a continuous one does not.
     */
    replace: (
        state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
        action: GameAction,
        effect: Effect
    ) => GameAction[] | null;
}

/**
 * Generic replacement dispatcher — the `replace` counterpart to `fireTriggers`
 * (push) and `applyStatModifiers` (pull). Wire a DSL's `replaceAction` hook to this.
 *
 * It walks the `kind: 'replacement'` effects in `state.effects` in resolution order
 * (`order`, ties broken by registration index — the same ordering triggers use, and
 * the seam for MTG's "the affected player chooses which replacement applies"), asks
 * each one's `replace` behavior from the registry, and returns the FIRST that fires
 * as a {@link ReplacementResult} carrying the effect's id for delta provenance.
 * Returns `null` if none apply, letting the action resolve normally.
 *
 * There is intentionally no per-card branching here: a new replacement effect is
 * one entry in `registry`, never an edit to this function or the DSL hook.
 */
export function resolveReplacements<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    registry: Record<string, ReplacementBehavior<TCounters, TFields, TCardDef, TEntityDef>>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    action: GameAction
): ReplacementResult | null {
    if (!state.effects) return null;

    const replacements = state.effects
        .map((eff, regIndex) => ({ eff, regIndex }))
        .filter(({ eff }) => eff.kind === 'replacement')
        .sort((a, b) => a.eff.order !== b.eff.order ? a.eff.order - b.eff.order : a.regIndex - b.regIndex);

    for (const { eff } of replacements) {
        const behavior = registry[eff.key];
        if (!behavior) continue;
        const result = behavior.replace(state, action, eff);
        if (result !== null) return { actions: result, effectId: eff.instanceId };
    }

    return null;
}

// ─── Deck helpers ────────────────────────────────────────────────────────────
//
// Decks are a GAME concept, not an engine one: raw decklists arrive as opaque
// setup input (createGameState's setupConfig passthrough) and each DSL's
// onSetup turns them into real entities in real fields. These helpers are the
// shared mechanics every deck-playing DSL wants — conveniences, not contracts.

/**
 * Hydrate one player's decklists (template ids) into card INSTANCES, ready for
 * a DSL's onSetup to shuffle and distribute into fields. Instance ids are
 * minted deterministically as `<playerId>_<deckId>_card_<n>` (n per deck, in
 * list order) — determinism here is load-bearing: replay and goldens depend on
 * the same input producing the same ids. Copies every non-function template
 * property onto the instance so it serializes cleanly. Throws on unknown ids —
 * hydration is past the point of graceful rejection (validate decks at the
 * host boundary first).
 */
export function hydrateDecks<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    playerId: string,
    decks: Record<string, string[]>
): Record<string, HydratedEntity<TCardDef>[]> {
    const out: Record<string, HydratedEntity<TCardDef>[]> = {};
    for (const [deckId, cardIds] of Object.entries(decks)) {
        let cardCounter = 0;
        out[deckId] = cardIds.map(cardId => {
            const cardDef = dsl.cards?.[cardId];
            if (!cardDef) {
                throw new Error(`Card definition '${cardId}' not found in DSL`);
            }
            const hydrated = {
                id: `${playerId}_${deckId}_card_${cardCounter++}`,
                entityId: cardDef.id,
            } as Record<string, unknown>;
            for (const key of Object.keys(cardDef)) {
                if (key === 'id') continue;
                const val = (cardDef as Record<string, unknown>)[key];
                if (typeof val !== 'function') hydrated[key] = val;
            }
            return hydrated as HydratedEntity<TCardDef>;
        });
    }
    return out;
}

/**
 * The size/copy check most single-deck games want, offered as a CONVENIENCE
 * for each game module's exported deck validator — never imposed by the
 * engine (a game with a main + material deck composes this per deck, or
 * ignores it entirely). Returns true or a human-readable rejection. Which
 * templates are includable is the caller's knowledge too — pass `includable`.
 */
export function validateSingleDeck<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string; name?: string },
    TEntityDef
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    cards: string[] | undefined,
    rules: {
        minSize: number;
        maxSize?: number;
        maxCopies: number;
        /** Templates exempt from maxCopies (e.g. basic lands). */
        unlimitedCopies?: (def: TCardDef) => boolean;
        /** May this template be included? (tokens/system templates say no) */
        includable?: (def: TCardDef) => boolean;
        /** Label used in rejections (names the sub-deck in multi-deck games). */
        deckLabel?: string;
    }
): true | string {
    const label = rules.deckLabel ?? 'Deck';
    if (!cards) return `${label} is missing.`;
    if (cards.length < rules.minSize) {
        return `${label} has ${cards.length} cards — minimum is ${rules.minSize}.`;
    }
    if (rules.maxSize !== undefined && cards.length > rules.maxSize) {
        return `${label} has ${cards.length} cards — maximum is ${rules.maxSize}.`;
    }
    const counts = new Map<string, number>();
    for (const id of cards) counts.set(id, (counts.get(id) ?? 0) + 1);
    for (const [id, count] of counts) {
        const def = dsl.cards?.[id];
        if (!def) return `Unknown card '${id}'.`;
        if (rules.includable && !rules.includable(def)) {
            return `'${def.name ?? id}' cannot be included in a deck.`;
        }
        if (count > rules.maxCopies && !(rules.unlimitedCopies?.(def) ?? false)) {
            return `${count} copies of '${def.name ?? id}' — maximum is ${rules.maxCopies}.`;
        }
    }
    return true;
}
