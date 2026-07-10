export type CounterType = 'number' | 'player' | 'string' | 'boolean';

export type CounterDefinition =
    | { id: string; name: string; type: 'number'; initialValue: number; perPlayer: boolean }
    | { id: string; name: string; type: 'boolean'; initialValue: boolean; perPlayer: boolean }
    | { id: string; name: string; type: 'string'; initialValue: string; perPlayer: boolean }
    /** A `player`-typed counter's `initialValue` is taken literally — no
     *  sentinels. Player ids don't exist until createGameState, so a counter
     *  that should start at "the first player" initializes to a placeholder
     *  (e.g. '') and is bound to a real id by the DSL's `onSetup`, which
     *  receives the built skeleton with `state.players` in hand. */
    | { id: string; name: string; type: 'player'; initialValue: string; perPlayer: boolean };

/**
 * Computes which players may see a field('s partition's) CONTENTS in a
 * per-player view. Deliberately a function of the player pool and the
 * partition owner ONLY — never of game state. State-dependent sight ("while X
 * is in play, your hand is revealed") is the reveals store's job; keeping
 * state out of this signature is what preserves the static-baseline /
 * dynamic-exception split. The common cases have canonical helpers
 * (`visibleToAll` / `visibleToOwner` / `visibleToNone` in game/view.ts);
 * anything else — a Hanabi hand every player sees EXCEPT its owner, a
 * partner-visible zone — is a one-line lambda.
 */
export type FieldVisibility = (players: string[], ownerId: string | null) => string[];

export interface FieldDefinition {
    id: string;
    name: string;
    isOrdered: boolean;
    perPlayer: boolean;
    /**
     * Who may see this field's CONTENTS in a per-player view (playerView).
     * Absent → everyone (public). `ownerId` is the partition's player for
     * perPlayer fields, null for global ones. Unseen entities become
     * count-preserving stubs; exceptions are punched via the reveals store
     * (REVEAL_ENTITY), never by changing this. Visibility is VIEW metadata:
     * dispatch and rules enforcement always operate on full truth; this only
     * governs what playerView redacts.
     */
    visibility?: FieldVisibility;
}

/**
 * One entry in the reveals store (`state.reveals`): an exception to a field's
 * static visibility, granting the named viewers sight of one entity. Written by
 * the REVEAL_ENTITY / CONCEAL_ENTITY engine actions; consumed only by
 * playerView. Identity-based (never positional) so it survives zone reorders.
 * What a player SAW and remembers is deliberately not state — information in a
 * delivered view can't be unsent; this store only answers "visible right now".
 */
export interface RevealEntry {
    /** Instance id of the revealed entity. */
    entityId: string;
    /** Who may see it: specific player ids, or every player. */
    toPlayers: string[] | 'all';
}

/** The value space of per-instance entity/effect counters. JSON-safe scalars
 *  only — the bags must survive hydration, deep-freeze, and playerView. */
export type EntityCounterValue = number | boolean | string;

/**
 * A per-entity visibility override (PURE DATA — it rides serialized state, so
 * unlike a field's {@link FieldVisibility} function it must be plain data). The
 * EXPLICIT LIST of player ids who may see the entity — when present it REPLACES
 * that entity's field default in the projection; the reveals store still
 * punches sight open on top. This is how a card is FACE DOWN in an otherwise-
 * public zone (a foretold card in exile, a morph on the battlefield): the field
 * stays public, but the entity is seen only by whom this names. `[ownerId]` =
 * face down to its owner; `[]` = no one; `state.players` = everyone. Named
 * shortcuts (owner/all/none) are a DSL-level convenience over these arrays, not
 * an engine concept. Written/cleared by the SET_ENTITY_VISIBILITY engine action.
 */
export type EntityVisibility = string[];

/**
 * One PRESENTATION layer of an entity's identity (capability C — a face-down
 * permanent, and future "becomes X" / DFC / morph overlays, compose as an
 * ordered stack of these). PURE, ALREADY-RESOLVED DATA: `snapshot` holds the
 * characteristics for this layer as plain fields; the engine ships them
 * opaquely and NEVER computes them (all stat/identity math lives in the DSL's
 * {@link GameDefinition.presentationLayers} hook). Visibility is per-LAYER: a
 * hidden base layer names `[ownerId]`; the public/active layer omits it. In
 * `playerView` an entity's ACTIVE layer is shipped to EVERY viewer identically
 * (the resolved gameplay outcome is viewer-independent) while hidden layers ride
 * only where their `visibility` admits the viewer — so a non-owner receives the
 * public shell alone and never the identity beneath it.
 */
export interface EntityLayer {
    /** `'active'` = the resolved gameplay outcome; always shipped, and its
     *  snapshot becomes the projected entity's top-level identity. Any other
     *  tag (`'base'`, …) is an underlying layer shown only where `visibility`
     *  admits the viewer. */
    tag: string;
    /** Who may see THIS layer (see {@link EntityVisibility}). Absent → everyone
     *  (the active layer leaves it absent so it stays viewer-independent). */
    visibility?: EntityVisibility;
    /** The resolved characteristic/identity fields for this layer — plain,
     *  serializable data the engine ships without interpreting. */
    snapshot: Record<string, unknown>;
}

export type HydratedEntity<TDef> = {
    id: string;
    entityId: string;
    /**
     * Mutable per-instance state — THE engine-level contract behind
     * MODIFY_ENTITY_COUNTER (whose reducer always owned the write; this field
     * makes the type system tell the same truth). The engine stores and
     * copies the bag opaquely; each DSL NARROWS it with its own schema
     * (MtgInstanceCounters, …) for meaning. Same contract as
     * {@link Effect.counters}.
     */
    counters?: Record<string, EntityCounterValue | undefined>;
    /** Face-down state: a per-entity visibility override (see
     *  {@link EntityVisibility}). Absent → the entity's field default governs.
     *  An engine-owned field (redaction is the engine's job), written only by
     *  the SET_ENTITY_VISIBILITY action. */
    visibility?: EntityVisibility;
} & TDef;

export interface GameAction {
    type: string;
    playerId?: string;
    payload?: Record<string, unknown>;
    /**
     * Engine-stamped provenance on the delta log — never set by callers. The delta
     * is a complete journal of *attempts*: entries that did not actually execute
     * stay in the log but are marked here, so "did this entry execute?" is
     * decidable for any entry via {@link actionExecuted}. A replaced action gets
     * `replacedByEffect` (the id of the effect that replaced it) and each
     * replacement action gets `replacesActionIndex` (the delta index of the action
     * it resolves in place of) — the two point at each other, so a client can pair
     * a shield-pop with the exact hit it ate. An internal action whose guard
     * rejected it gets `fizzled` (the rejection reason) instead of executing.
     */
    meta?: {
        /** Set when this action was replaced (its reducer skipped) — the source of
         *  truth for `actionExecuted`. `replacedByEffect` additionally names the
         *  causing effect for provenance WHEN the replacement supplied one, but a
         *  replacement need not (ReplacementResult.effectId is optional), so the
         *  bare `replaced` flag is what marks the action as not-executed. */
        replaced?: boolean;
        replacedByEffect?: string;
        replacesActionIndex?: number;
        /** Guard rejection reason when a queued internal action fizzled instead of executing. */
        fizzled?: string;
    };
}

/**
 * Result of a {@link GameDefinition.replaceAction} hook when it replaces an action:
 * the actions to run in the original's place, plus the id of the effect that caused
 * the replacement (recorded on the delta for provenance). Return `null` from the
 * hook instead to let the original action proceed unchanged.
 */
export interface ReplacementResult {
    actions: GameAction[];
    effectId?: string;
}

/** Where an action being guarded came from. */
export type ActionOrigin =
    /** The root action a client passed to `dispatch` (i.e. player/UI input). */
    | 'external'
    /** Enqueued by the engine while resolving a dispatch (trigger, effect, phase hook). */
    | 'internal';

/**
 * Provenance passed to a `guard` so it can enforce rules differently for player
 * input vs. engine-internal actions — e.g. an effect-only action can reject any
 * `external` attempt to dispatch it directly while allowing `internal` ones.
 */
export interface ActionContext {
    origin: ActionOrigin;
}

/**
 * Field name that {@link GENERATE_RANDOM} injects into each of its follow-up
 * (`then`) actions' payloads. A single draw is delivered as a `number`; when the
 * request specifies `count`, it is delivered as a `number[]` of that length.
 */
export const RANDOM_RESULT_KEY = '_random' as const;

/**
 * Describes how a single random draw should be shaped.
 *  - `float`: a float in [0, 1).
 *  - `int`: an integer in [min, max] (inclusive).
 * `pick`-style selection is intentionally NOT an engine mode — build it in the
 * DSL layer on top of `int` (see the helpers in `dsls/shared.ts`).
 */
export type RandomSpec =
    | { mode: 'float' }
    | { mode: 'int'; min: number; max: number };

/**
 * Payload for the engine-level `GENERATE_RANDOM` action. The engine reads
 * `state.seed` + `state.nonce`, produces `count ?? 1` deterministic draws
 * (advancing the nonce by exactly that many), and enqueues each `then` action
 * with the result injected at {@link RANDOM_RESULT_KEY}. Because the value flows
 * through the action queue into a normal DSL action, the consumer can branch on
 * it freely — no mutable provider and no persistent register in the state tree.
 */
export interface GenerateRandomPayload {
    spec: RandomSpec;
    /** When set, produce this many draws and inject them as a `number[]`. */
    count?: number;
    /** Follow-up action(s) to enqueue, each receiving the roll at `_random`. */
    then?: GameAction | GameAction[];
}

/**
 * Payload for the engine-level `SHUFFLE_FIELD` action: deterministically
 * reorders one field array (Fisher–Yates over `state.seed` + `state.nonce`,
 * advancing the nonce by `length - 1` draws). This is the mid-game counterpart
 * to the setup-time `shuffle` helper, which `onSetup` uses directly but which
 * nothing inside a dispatch can reach — mulligans, "shuffle into your library"
 * effects, and deck resets all need reordering as a queueable action.
 */
export interface ShuffleFieldPayload {
    /** Field to shuffle. Per-player fields also require `playerId`. */
    field: string;
    playerId?: string;
    /** When set, permute ONLY the positions currently occupied by these
     *  entities (seeded, in place — other positions are untouched). The
     *  subset counterpart of the full shuffle: "put the rest on the bottom
     *  of your library in a random order" randomizes the bottomed cards
     *  without disturbing the rest of the deck. Ids not present in the
     *  field are ignored. */
    entityIds?: string[];
}

export interface GameActionDefinition<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    id: string;
    /**
     * Return `true` to allow, or a string error message to reject. The `context`
     * tells the guard whether this is player input (`external`) or an
     * engine-enqueued action (`internal`); effect-only actions use it to refuse
     * direct dispatch. Existing two-argument guards remain valid.
     */
    guard?: (
        state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
        action: GameAction,
        context: ActionContext
    ) => true | string;
    /**
     * Optional: enumerate the candidate actions of this type available to
     * `playerId` in `state` — the *generator* half of the query/verify pair
     * (`availableActions`). It may freely OVER-produce: `availableActions` runs
     * every candidate back through `guard` (origin `external`), so the guard,
     * not this hook, is the authority on legality. Omit for effect-only /
     * engine-internal actions with no player-facing form. `SUBMIT_CHOICE`'s hook
     * expands a pending choice's answer space via the template's
     * `enumerateAnswers`. Purity: read-only, no dispatch — a plain generator.
     */
    enumerate?: (
        state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
        playerId: string
    ) => GameAction[];
    execute: (
        state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
        action: GameAction
    ) => GameAction[];
    /**
     * Optional: redact THIS root action's delta payload for a viewer. Root DSL
     * actions are PUBLIC announcements by default (casting, passing, plotting a
     * face-up card) and omit this, passing through playerDelta unscrubbed. A
     * SECRET action — one that names an entity the opponent can't see, like
     * FORETELL exiling a card straight from the hidden hand — implements it to
     * blank the identifying bits while keeping the fact-of-the-action public.
     * `canSee(entityId)` answers the viewer's sight AT THIS ACTION'S MOMENT (the
     * replay state playerDelta judges each entry against). Pure: returns a
     * scrubbed COPY, never mutates.
     */
    redactDelta?: (
        action: GameAction,
        canSee: (entityId: string) => boolean
    ) => GameAction;
}

export interface PhaseDefinition<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    id: string;
    name: string;
    shouldAdvance: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, lastAction?: GameAction) => boolean;
    /** Successor override, consulted on every advance OF this phase before the
     *  turn's phase-order index math. Return a phase id for an IN-TURN transition
     *  (no END_TURN/START_TURN, no turn-count bump — even when this phase is last
     *  in the list); return null for the default order. Runs against the
     *  post-onExit state. This is what lets a phase live OUTSIDE every turn's
     *  `phases` list (a "detached" phase — e.g. a re-entrant combat subroutine):
     *  such a phase is only reachable via some phase's `next` and MUST itself
     *  route via `next` — advancing a detached phase without a route throws.
     *  Routing cycles are caught by the auto-advance iteration bound. */
    next?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>) => string | null;
    onEnter?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>) => GameAction[];
    /** Exit effects belong to the phase that declared them: the returned
     *  actions are drained against the PRE-advance state — the phase pointer,
     *  turn, and active player move only after they resolve. (An effect meant
     *  to run under the NEXT phase belongs in that phase's onEnter.) */
    onExit?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>) => GameAction[];
}

export interface TurnDefinition {
    id: string;
    name: string;
    phases: string[];
}

export interface ResolvedTurn {
    turnId: string;
    startPhaseId?: string;
    /** Override WHO takes the next turn (extra turns, turn-order effects).
     *  When set, the engine uses this player instead of round-robin
     *  rotation; the DSL owns all rules logic (e.g. an extra-turns counter).
     *  Must be a player in `state.players`. */
    activePlayerId?: string;
}

export interface GameDefinition<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    counters: CounterDefinition[];
    fields: FieldDefinition[];
    phases: Record<string, PhaseDefinition<TCounters, TFields, TCardDef, TEntityDef>>;
    turns: Record<string, TurnDefinition>;
    gameActions: Record<string, GameActionDefinition<TCounters, TFields, TCardDef, TEntityDef>>;
    /**
     * The setup stage: `onSetup` builds the starting world, and
     * `shouldAdvance` is the stage's advancement gate — the same contract as
     * a phase's `shouldAdvance`, applied to the game's FIRST transition
     * (setup → play).
     * While it returns false, the settled game rests with the reserved
     * `turnState.phaseId === 'setup'`: no START_TURN, no resolveTurn, no
     * initial-phase onEnter — the game clock has not started. The dispatch
     * whose settled state satisfies the gate carries the entire game start in
     * its delta (resolveTurn then sees the post-setup-decision state). Omit
     * `shouldAdvance` for games without pregame decisions: play begins
     * immediately. 'setup' is a reserved phase id (validateDsl rejects
     * declaring it).
     */
    setup?: {
        /** Game-specific setup rules (deck hydration/distribution, starting
         *  hands, seeding pregame decisions) — a direct pure state transform,
         *  run once by createGameState on the structural skeleton. Unlike a
         *  phase's onEnter it returns the next STATE, not actions: setup
         *  builds the world the action queue will run in, and journals
         *  nothing. `setupConfig` is createGameState's opaque per-player
         *  input (keyed by playerId — decklists, hero/class, commander,
         *  starting resources), passed straight through as an argument; it
         *  never rides the state, so there is nothing to clean up or redact.
         *  The hook casts it to its own shape. */
        onSetup?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, setupConfig?: Record<string, unknown>) => GameState<TCounters, TFields, TCardDef, TEntityDef>;
        shouldAdvance?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>) => boolean;
    };
    initialTurnId?: string;
    initialPhaseId?: string;
    resolveTurn?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, playerId: string) => ResolvedTurn;
    cards?: Record<string, TCardDef>;
    entities?: Record<string, TEntityDef>;
    /**
     * Prototype registry for card types (e.g. 'minion', 'spell').
     * Individual card definitions inherit these default behaviors via `getCardBehavior`,
     * and may override any property. Uses plain object spread — no JS class inheritance.
     */
    cardTypes?: Record<string, Partial<TCardDef>>;
    /**
     * State-Based Actions hook. The engine calls this exactly once whenever the action queue
     * completely empties. Use this hook to sweep the board for game-rule invariants that must
     * always hold (e.g. minion death when damageTaken >= baseHealth) and enqueue corrective
     * actions. If any actions are enqueued, the engine re-drains the queue and calls this hook
     * again, repeating until the queue empties with no new actions.
     *
     * `recentActions` is the slice of the delta log resolved since this hook last ran (or,
     * on its first call, everything resolved so far) — in FIFO order, most-recent last. This
     * is what makes *event-keyed* triggers possible ("whenever a minion takes damage…"):
     * state alone can't see an event that left no residue in the final state, but the action
     * that caused it is right here. Filter it for the action shape that signals the event
     * you care about (e.g. a `MODIFY_ENTITY_COUNTER` on `damageTaken`).
     *
     * The engine core is intentionally unaware of specific SBA or trigger rules — this hook
     * is the DSL's responsibility.
     */
    onStateSettled?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, recentActions: GameAction[]) => GameAction[];
    /**
     * Replacement-effect hook. Before the engine resolves each dequeued action, it
     * offers the action to this hook. Returning `null` lets the action resolve
     * normally. Returning a {@link ReplacementResult} *replaces* it: the original
     * action is still logged to the delta (so a client can animate the attempt —
     * e.g. an attack or an incoming hit) but its normal effect does NOT run; the
     * result's `actions` are enqueued in its place, and its `effectId` is recorded
     * on the delta as provenance. This is the "if X *would* happen, instead Y" seam
     * — e.g. Divine Shield replaces a `DAMAGE_TARGET` into a shielded minion with a
     * shield-pop, so no damage (and no downstream `DAMAGE_DEALT`) is produced.
     *
     * The engine owns only the interception point; what gets replaced and how is
     * DSL policy. Typically driven by `kind: 'replacement'` effects in `state.effects`,
     * dispatched generically through a per-game replacement registry (see
     * `resolveReplacements` in `dsls/shared.ts`) rather than hand-written per card.
     */
    replaceAction?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, action: GameAction) => ReplacementResult | null;
    /**
     * PRESENTATION-LAYER hook (capability C). For an entity that DISPLAYS as
     * something other than its raw identity — an MTG face-down permanent shows a
     * public 2/2 shell while its real card stays owner-only — return its ordered
     * {@link EntityLayer}s, each an already-resolved snapshot with its own
     * visibility. Return `undefined` for ordinary entities (the overwhelming
     * default, and every entity in a DSL that omits this hook): they project
     * EXACTLY as before — the full entity, or a count-preserving HIDDEN_STUB.
     *
     * The engine ships the ACTIVE layer to every viewer identically and
     * withholds hidden layers per their `visibility`, so both leak-safety and
     * the viewer-independent-active invariant are enforced by the projection,
     * not by the caller. Game-agnostic: the engine only iterates and filters
     * layers; a face-down permanent being "a 2/2" is the DSL's knowledge inside
     * the hook, never the engine's. Consulted only by `playerView`.
     */
    presentationLayers?: (
        state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
        entity: HydratedEntity<TCardDef>
    ) => EntityLayer[] | undefined;
}

export interface TurnState {
    activePlayerId: string | null;
    turnId: string | null;
    phaseId: string | null;
    /** Global turn counter, incremented each time any player's turn ends. */
    turnNumber: number;
    /** Per-player count of completed turns. */
    playerTurnCounts: Record<string, number>;
}

/**
 * A registered, source-bound effect — the single data model for both continuous
 * modifiers ("this creature gets +1/+1") and triggered abilities ("whenever a
 * minion takes damage, …"). A card pushes one into `state.effects` (via ADD_EFFECT,
 * typically on entering play). The engine treats it as an opaque, serializable
 * record: it owns the store and the add/remove/reorder reducers but never
 * interprets the fields. The DSL interprets it — `kind` selects the consuming
 * subsystem, `key` points into that card's per-kind behavior map — via the
 * `applyStatModifiers` (modifiers) and `fireTriggers`/`sweepEffects` patterns.
 *
 * Modifiers and triggers share this spine (identity, source, lifetime, ordering)
 * but are consumed differently: a modifier is *pulled* — folded into a value on
 * demand; a trigger is *pushed* — fired to enqueue actions when its event resolves.
 * That consumption split, not the storage, is the real boundary between them.
 */
export interface Effect {
    /** Unique ID for this specific registration (buff instance / trigger instance). */
    instanceId: string;
    /** The entity that owns/provides the effect. */
    sourceInstanceId: string;
    /** The DSL card template ID, to look up the behavior (e.g. 'raid_leader'). */
    sourceTemplateId: string;
    /** Which subsystem consumes this: 'modifier' | 'trigger' | (future) 'replacement'. */
    kind: string;
    /** Pointer into the source card def's per-kind behavior map (was modifierKey/triggerKey). */
    key: string;
    /**
     * Deterministic resolution priority, interpreted per-kind: for a modifier it is
     * the application layer (10 SET before 20 ADD) in the stat fold; for a trigger
     * it is firing order (lower fires first). Ties break by registration order
     * (position in `state.effects`), i.e. a timestamp. Mutable via SET_EFFECT_ORDER.
     */
    order: number;
    /** Single-target effects (a modifier buff, a replacement shield): the affected
     *  entity. Absent for auras (which select targets via `matchTarget`). Opaque to
     *  the engine. */
    targetId?: string;
    /** Opaque per-instance parameters (an X magnitude, a chosen color, …) —
     *  the same engine-stores/DSL-interprets contract as entity counters
     *  ({@link HydratedEntity}). Written ONCE at ADD_EFFECT; deliberately no
     *  mutation action until a card genuinely needs mutable effect state
     *  (fewer write paths, same replay story). */
    counters?: Record<string, EntityCounterValue>;
}

export interface GameState<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    players: string[];
    counters: TCounters;
    fields: TFields;
    turnState: TurnState;
    /** Registered effects — modifiers and triggers share one store. Engine owns it; the DSL interprets. */
    effects?: Effect[];
    /** Visibility exceptions — see RevealEntry. Absent until the first reveal. */
    reveals?: RevealEntry[];
    /** Entropy source for all randomness. Caller-supplied via createGameState; the engine never mints it. */
    seed: string;
    /** Monotonic draw cursor. Each random draw consumes one nonce, keeping draws reproducible. */
    nonce: number;
}

/**
 * What one player is allowed to see: a GameState projected through field
 * visibility and the reveals store, with the entropy source REMOVED — a view
 * containing seed+nonce would let any client re-run the setup shuffle and read
 * every hidden zone. Views are PROJECTIONS, not transitions: dispatch always
 * returns full truth; the host calls playerView before sending state to a
 * client. Hidden entities are replaced by count-preserving stubs
 * (`{ id: '', entityId: '', hidden: true }`) — identical and id-less, so zone
 * sizes stay public while the instance-id↔identity join is severed.
 */
export type PlayerViewOf<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> = Omit<GameState<TCounters, TFields, TCardDef, TEntityDef>, 'seed' | 'nonce'> & {
    /** The player this view was projected for. */
    viewerId: string;
};

/** The stub playerView substitutes for an entity the viewer may not see. */
export interface HiddenEntityStub {
    id: '';
    entityId: '';
    hidden: true;
}

export interface DispatchResult<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>;
    previousState: GameState<TCounters, TFields, TCardDef, TEntityDef>;
    delta: GameAction[];
    error?: string;
}

export interface SettleResult<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>;
    delta: GameAction[];
}
