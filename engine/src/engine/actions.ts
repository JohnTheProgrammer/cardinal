import {
    EntityCounterValue, EntityVisibility, GameAction, GameState, GameDefinition, Effect, GenerateRandomPayload, ShuffleFieldPayload, ActionContext, RANDOM_RESULT_KEY, RevealEntry } from './types.js';
import { findEntity, insertEntityIntoField, updateEntityInState, drawRandom, shuffle } from './utility.js';
// ─── Guard Helpers ─────────────────────────────────────────────────────────────

/**
 * A guard that rejects any direct (`external`) dispatch, allowing the action only
 * when the engine enqueues it (`internal`). Use for effect-only actions — damage,
 * destruction, discard — that should never be player-dispatchable. Usable directly
 * (`guard: internalOnly`) or composed inside a larger guard via `context.origin`.
 */
export function internalOnly(_state: unknown, action: GameAction, context: ActionContext): true | string {
    return context.origin === 'internal'
        ? true
        : `Action '${action.type}' is internal and cannot be dispatched directly.`;
}

/**
 * Whether a delta entry actually executed. The delta is a complete journal of
 * *attempts* — replaced actions (`meta.replacedByEffect`) and guard-fizzled
 * actions (`meta.fizzled`) stay in the log for animation/history but never ran.
 * This is the single predicate every delta consumer applies to distinguish the
 * two: history/clients read the whole journal; anything deriving *facts* from
 * the log (triggers via `fireTriggers`, statistics, delta-folding) must filter
 * with this. Triggers observe what happened, not what was attempted — a
 * replacement that wants to be observable emits a semantic event action of its
 * own (e.g. a DAMAGE_PREVENTED marker) in its replacement list.
 */
export function actionExecuted(action: GameAction): boolean {
    return action.meta?.replaced !== true && action.meta?.replacedByEffect === undefined && action.meta?.fizzled === undefined;
}

// ─── Engine Action Payloads & Constructors ────────────────────────────────────
//
// `GameAction.payload` is intentionally loose (`Record<string, unknown>`) so the
// queue and delta log can carry any DSL action. These named payload types and
// constructor helpers put a typed, autocompleting surface in front of the
// built-in engine actions: DSL code that builds them via these helpers gets
// compile-time checking of the payload shape instead of an untyped object
// literal. The engine reducers (`engineActionRegistry`) read the same types.

export interface ModifyCounterPayload<TCounter extends string = string> {
    counterId: TCounter;
    /** REQUIRED for a per-player counter — there is no active-player fallback
     *  (engine reducers never read turnState). A DSL wanting that default
     *  supplies it at emit time in its writes facade. */
    playerId?: string;
    /** `add` is relative, per the counter's declared type: numbers sum, strings
     *  CONCATENATE (append) — the simultaneity-law-safe write for cumulative
     *  string state (unlike MODIFY_ENTITY_COUNTER, whose `add` is numeric-only). */
    operation: 'add' | 'set';
    /** `null` is valid for a `player`-typed counter (meaning "no player"). */
    value: number | string | boolean | null;
}

export interface ModifyEntityCounterPayload {
    entityId: string;
    counterKey: string;
    operation: 'add' | 'set';
    /** Entity counters may be numeric (e.g. damageTaken), boolean (e.g.
     *  summoningSickness), or string — raw per-instance data like a stack object's
     *  persisted cast-time choices (targets, controller). `add` is numeric-only.
     *  (The value space is {@link EntityCounterValue} — the engine-level bag
     *  contract on HydratedEntity.) */
    value: EntityCounterValue;
}

export interface MoveEntityPayload<TField extends string = string> {
    entityId: string;
    toField: TField;
    /** Destination partition owner. Optional when the entity already sits in
     *  a per-player field (its current owner is inferred); REQUIRED when
     *  moving from a global field into a per-player one — there is no
     *  active-player fallback (silent mis-attribution on the opponent's
     *  turn), a missing owner throws. */
    toPlayerId?: string;
    /** Insert position within the destination field; appended if omitted. */
    index?: number;
}

export interface PlaceEntityPayload<TField extends string = string> {
    /** Fully-formed entity instance to insert (must carry a unique `id`). Used to
     *  bring newly-created entities — summoned tokens, transformed minions — into
     *  play, complementing MOVE_ENTITY which only relocates existing ones. */
    entity: { id: string; entityId: string } & Record<string, unknown>;
    toField: TField;
    /** Destination partition owner. REQUIRED for a per-player destination —
     *  a new entity has no current owner to infer, and there is no
     *  active-player fallback (a token summoned during the opponent's turn
     *  must say whose board it enters); missing owner throws. */
    toPlayerId?: string;
    /** Insert position within the destination field; appended if omitted. */
    index?: number;
}

export interface RemoveEntityPayload {
    /** Entity to delete from the state tree entirely — the inverse of
     *  PLACE_ENTITY. For things that cease to exist (resolved ability
     *  stack-objects, destroyed tokens), NOT for zone changes (use MOVE_ENTITY:
     *  a dead card goes to a graveyard; a ceased ability goes nowhere). */
    entityId: string;
}

export interface RevealEntityPayload {
    /** Who gains sight: specific player ids, or 'all' (a public reveal). */
    toPlayers: string[] | 'all';
    /** Direct form: exact entity instance ids to reveal. */
    entityIds?: string[];
    /** Positional form (used when `entityIds` is absent): reveal `amount`
     *  entities of `field` (partition `fieldPlayerId` if per-player) starting at
     *  `index` — "reveal the top 3 of your library" without naming ids. Resolved
     *  to concrete entity ids AT EXECUTION TIME and stored as ids, so the reveal
     *  survives later zone reorders (a positional record would silently drift). */
    field?: string;
    /** REQUIRED when `field` is per-player — no active-player fallback
     *  (engine reducers never read turnState). */
    fieldPlayerId?: string;
    /** Start position within the field; defaults to 0. */
    index?: number;
    /** How many entities from `index`; defaults to 1. */
    amount?: number;
}

export interface ConcealEntityPayload {
    /** Reveal entries to retract, by revealed entity id (all viewers). The
     *  static field visibility takes over again. Note this only ends the
     *  engine's "visible right now" answer — what a player already saw in a
     *  delivered view is theirs to remember. */
    entityIds: string[];
}

export interface SetEntityVisibilityPayload {
    /** Instance id of the entity to turn face down (or face up). */
    entityId: string;
    /** The per-entity override to stamp (see {@link EntityVisibility}), or
     *  `null`/absent to CLEAR it — the entity reverts to its field default
     *  (turns face up). Distinct from the reveals store (which grants extra
     *  sight per viewer); this sets the entity's own base visibility. */
    visibility: EntityVisibility | null;
}

export interface AddEffectPayload {
    effect: Effect;
}

export interface RemoveEffectPayload {
    instanceId: string;
}

export interface SetEffectOrderPayload {
    instanceId: string;
    order: number;
}

/**
 * Typed input for {@link addModifier} — the modifier facet of an Effect. Kept as a
 * distinct shape (with `modifierKey`/`layer`) so DSL authoring reads naturally;
 * the constructor maps it onto the unified Effect record (kind 'modifier').
 */
export interface AddModifierPayload {
    modifier: {
        instanceId: string;
        sourceInstanceId: string;
        sourceTemplateId: string;
        modifierKey: string;
        layer: number;
        targetId?: string;
        /** Per-instance parameters — see {@link Effect.counters}. */
        counters?: Record<string, EntityCounterValue>;
    };
}

/**
 * Typed input for {@link addTrigger} — the trigger facet of an Effect. `order`
 * defaults to 0 (HS play order via registration-timestamp tiebreak); games that
 * order triggers explicitly (MTG APNAP) can set it or adjust later via
 * {@link setEffectOrder}.
 */
export interface AddTriggerPayload {
    trigger: {
        instanceId: string;
        sourceInstanceId: string;
        sourceTemplateId: string;
        triggerKey: string;
        order?: number;
    };
}

/** Builds a `GameAction`, narrowing a typed engine payload to the loose queue shape. */
function build(type: string, payload: object, playerId?: string): GameAction {
    const action: GameAction = { type, payload: payload as Record<string, unknown> };
    if (playerId !== undefined) action.playerId = playerId;
    return action;
}

export const modifyCounter = <TCounter extends string = string>(payload: ModifyCounterPayload<TCounter>, playerId?: string): GameAction =>
    build('MODIFY_COUNTER', payload, playerId);

export const modifyEntityCounter = (payload: ModifyEntityCounterPayload, playerId?: string): GameAction =>
    build('MODIFY_ENTITY_COUNTER', payload, playerId);

export const moveEntity = <TField extends string = string>(payload: MoveEntityPayload<TField>, playerId?: string): GameAction =>
    build('MOVE_ENTITY', payload, playerId);

export const placeEntity = <TField extends string = string>(payload: PlaceEntityPayload<TField>, playerId?: string): GameAction =>
    build('PLACE_ENTITY', payload, playerId);

export const removeEntity = (payload: RemoveEntityPayload, playerId?: string): GameAction =>
    build('REMOVE_ENTITY', payload, playerId);

export const revealEntity = (payload: RevealEntityPayload, playerId?: string): GameAction =>
    build('REVEAL_ENTITY', payload, playerId);

export const concealEntity = (payload: ConcealEntityPayload, playerId?: string): GameAction =>
    build('CONCEAL_ENTITY', payload, playerId);

export const setEntityVisibility = (payload: SetEntityVisibilityPayload, playerId?: string): GameAction =>
    build('SET_ENTITY_VISIBILITY', payload, playerId);

export const addEffect = (payload: AddEffectPayload, playerId?: string): GameAction =>
    build('ADD_EFFECT', payload, playerId);

export const removeEffect = (payload: RemoveEffectPayload, playerId?: string): GameAction =>
    build('REMOVE_EFFECT', payload, playerId);

export const setEffectOrder = (payload: SetEffectOrderPayload, playerId?: string): GameAction =>
    build('SET_EFFECT_ORDER', payload, playerId);

/** Registers a continuous modifier. Typed sugar over {@link addEffect} (kind 'modifier'). */
export const addModifier = ({ modifier: m }: AddModifierPayload, playerId?: string): GameAction =>
    addEffect({
        effect: {
            instanceId: m.instanceId,
            sourceInstanceId: m.sourceInstanceId,
            sourceTemplateId: m.sourceTemplateId,
            kind: 'modifier',
            key: m.modifierKey,
            order: m.layer,
            ...(m.targetId !== undefined ? { targetId: m.targetId } : {}),
            ...(m.counters !== undefined ? { counters: m.counters } : {}),
        },
    }, playerId);

/** Registers a triggered ability. Typed sugar over {@link addEffect} (kind 'trigger'). */
export const addTrigger = ({ trigger: t }: AddTriggerPayload, playerId?: string): GameAction =>
    addEffect({
        effect: {
            instanceId: t.instanceId,
            sourceInstanceId: t.sourceInstanceId,
            sourceTemplateId: t.sourceTemplateId,
            kind: 'trigger',
            key: t.triggerKey,
            order: t.order ?? 0,
        },
    }, playerId);

export const generateRandom = (payload: GenerateRandomPayload, playerId?: string): GameAction =>
    build('GENERATE_RANDOM', payload, playerId);

export const shuffleField = (payload: ShuffleFieldPayload, playerId?: string): GameAction =>
    build('SHUFFLE_FIELD', payload, playerId);

// ─── Engine Action Registry ──────────────────────────────────────────────────
export const engineActionRegistry: Record<
    string,
    (
        state: GameState<any, any, any, any>,
        action: GameAction,
        dsl: GameDefinition<any, any, any, any>,
        enqueue: (act: GameAction) => void
    ) => GameState<any, any, any, any>
> = {
    /**
     * Deterministic randomness as a pure engine action. Reads `state.seed` +
     * `state.nonce`, produces `count ?? 1` draws (advancing the nonce by that
     * many), and enqueues each `then` follow-up action with the result injected
     * at `RANDOM_RESULT_KEY` ('_random'). A bare draw is delivered as a number;
     * when `count` is set it is delivered as a `number[]`. The value travels
     * through the queue into a normal DSL action, so the consumer can branch on
     * it — nothing random lives in a provider or in persistent state.
     */
    GENERATE_RANDOM: (state, action, _dsl, enqueue) => {
        const { spec, count, then } = (action.payload ?? {}) as unknown as GenerateRandomPayload;
        if (!spec) {
            throw new Error("GENERATE_RANDOM failed: missing 'spec' in payload.");
        }
        if (count !== undefined && (!Number.isInteger(count) || count < 1)) {
            throw new Error(`GENERATE_RANDOM failed: 'count' must be a positive integer, got ${count}.`);
        }

        const seed = state.seed;
        const startNonce = state.nonce;
        const n = count ?? 1;

        const draws: number[] = [];
        for (let i = 0; i < n; i++) {
            draws.push(drawRandom(seed, startNonce + i, spec));
        }
        const result: number | number[] = count === undefined ? draws[0]! : draws;

        // Deliver the roll to each follow-up action's payload, then enqueue.
        if (then) {
            const followUps = Array.isArray(then) ? then : [then];
            for (const followUp of followUps) {
                enqueue({
                    ...followUp,
                    payload: { ...(followUp.payload ?? {}), [RANDOM_RESULT_KEY]: result }
                });
            }
        }

        return { ...state, nonce: startNonce + n };
    },
    /**
     * Deterministically reorders one field array in place (Fisher–Yates over
     * `state.seed` + `state.nonce`, advancing the nonce by one draw per swap).
     * The queueable counterpart of the setup-time `shuffle` helper: mulligans
     * and "shuffle into your library" effects reorder decks mid-dispatch, where
     * `onSetup`-style direct state construction is unavailable. Shuffling a
     * field of length 0 or 1 is a valid no-op (the nonce does not advance).
     */
    SHUFFLE_FIELD: (state, action, _dsl) => {
        const { field, playerId, entityIds } = (action.payload ?? {}) as unknown as ShuffleFieldPayload;
        const fieldDef = _dsl.fields.find(f => f.id === field);
        if (!fieldDef) {
            throw new Error(`SHUFFLE_FIELD failed: field '${field}' is not defined in the DSL.`);
        }
        // With `entityIds`, permute ONLY the positions those entities occupy
        // (same seeded draw discipline; ids absent from the field are
        // ignored). Without it, the whole field shuffles.
        const reorder = (arr: any[]): { shuffled: any[]; nonce: number } => {
            if (entityIds === undefined) return shuffle(state.seed, state.nonce, arr);
            const wanted = new Set(entityIds);
            const positions: number[] = [];
            for (let i = 0; i < arr.length; i++) {
                if (wanted.has(arr[i].id)) positions.push(i);
            }
            const { shuffled: subset, nonce } = shuffle(state.seed, state.nonce, positions.map(i => arr[i]));
            const next = arr.slice();
            positions.forEach((pos, i) => { next[pos] = subset[i]; });
            return { shuffled: next, nonce };
        };
        const nextFields = { ...state.fields } as any;
        if (fieldDef.perPlayer) {
            if (!playerId) {
                throw new Error(`SHUFFLE_FIELD failed: field '${field}' is per-player, but no playerId was provided.`);
            }
            const perPlayer = nextFields[field] ?? {};
            const { shuffled, nonce } = reorder(perPlayer[playerId] ?? []);
            nextFields[field] = { ...perPlayer, [playerId]: shuffled };
            return { ...state, fields: nextFields, nonce };
        }
        const { shuffled, nonce } = reorder(nextFields[field] ?? []);
        nextFields[field] = shuffled;
        return { ...state, fields: nextFields, nonce };
    },
    MOVE_ENTITY: (state, action, dsl) => {
        const { entityId, toField, toPlayerId, index } = action.payload as unknown as MoveEntityPayload;

        const loc = findEntity(state, entityId);
        if (!loc) {
            throw new Error(`MOVE_ENTITY failed: Entity '${entityId}' not found in state.`);
        }

        const nextFields = { ...state.fields } as any;

        // 1. Remove entity from its current location
        const fromField = nextFields[loc.fieldName];
        if (Array.isArray(fromField)) {
            nextFields[loc.fieldName] = fromField.filter((e: any) => e.id !== entityId);
        } else if (fromField && loc.playerId) {
            const playerField = fromField[loc.playerId];
            if (Array.isArray(playerField)) {
                nextFields[loc.fieldName] = {
                    ...fromField,
                    [loc.playerId]: playerField.filter((e: any) => e.id !== entityId)
                };
            }
        }

        // 2. Add entity to its destination. The owner is the payload's
        // toPlayerId, else the entity's CURRENT owner (a same-player zone
        // change needs no toPlayerId). Deliberately NO active-player fallback:
        // an effect resolving on the opponent's turn that forgot toPlayerId
        // used to deposit the entity in the wrong player's partition silently
        // (global field → per-player field, e.g. stack → graveyard). A missing
        // owner now throws via insertEntityIntoField instead.
        const destFieldDef = dsl.fields.find(f => f.id === toField);
        if (!destFieldDef) {
            throw new Error(`MOVE_ENTITY failed: Target field '${toField}' is not defined in DSL.`);
        }
        insertEntityIntoField(nextFields, destFieldDef, loc.entity, toPlayerId || loc.playerId, index);

        return {
            ...state,
            fields: nextFields
        };
    },
    PLACE_ENTITY: (state, action, dsl) => {
        const { entity, toField, toPlayerId, index } = action.payload as unknown as PlaceEntityPayload;

        // Entity ids are unique BY CONSTRUCTION: two mints computed against the
        // same snapshot (sibling trigger firings, deferred choice groups) can
        // collide, and a collision is silent corruption — REMOVE_ENTITY and
        // findEntity operate on the first/all matches. Reject loudly at the
        // moment of application instead (the simultaneity law, spec §4.1a).
        if (findEntity(state, entity.id)) {
            throw new Error(
                `PLACE_ENTITY failed: an entity with id '${entity.id}' already exists — ` +
                `a duplicate mint (two sibling mints read the same sequence?). See spec §4.1a.`
            );
        }
        const destFieldDef = dsl.fields.find(f => f.id === toField);
        if (!destFieldDef) {
            throw new Error(`PLACE_ENTITY failed: Target field '${toField}' is not defined in DSL.`);
        }
        const nextFields = { ...state.fields } as any;
        // NO active-player fallback (same rationale as MOVE_ENTITY): a newly
        // introduced entity has no current owner to infer from, so a per-player
        // destination REQUIRES toPlayerId — a token summoned by a trigger on
        // the opponent's turn must say whose board it enters.
        insertEntityIntoField(nextFields, destFieldDef, entity, toPlayerId, index);

        return {
            ...state,
            fields: nextFields
        };
    },
    /** The inverse of PLACE_ENTITY: deletes an entity from the state tree
     *  entirely (no destination). Zone changes are MOVE_ENTITY's job — this is
     *  for objects that genuinely cease to exist. The full delta still records
     *  the removal, so history/replay lose nothing. */
    REMOVE_ENTITY: (state, action) => {
        const { entityId } = action.payload as unknown as RemoveEntityPayload;

        const loc = findEntity(state, entityId);
        if (!loc) {
            throw new Error(`REMOVE_ENTITY failed: Entity '${entityId}' not found in state.`);
        }

        const nextFields = { ...state.fields } as any;
        const fieldData = nextFields[loc.fieldName];
        if (Array.isArray(fieldData)) {
            nextFields[loc.fieldName] = fieldData.filter((e: any) => e.id !== entityId);
        } else if (fieldData && loc.playerId) {
            nextFields[loc.fieldName] = {
                ...fieldData,
                [loc.playerId]: fieldData[loc.playerId].filter((e: any) => e.id !== entityId)
            };
        }

        const result = {
            ...state,
            fields: nextFields
        };
        // A reveal without an existing entity is a dangling record (and a slow
        // state leak — the `ceased`-zone lesson): sweep it with the entity.
        if (state.reveals?.some(r => r.entityId === entityId)) {
            result.reveals = state.reveals.filter(r => r.entityId !== entityId);
        }
        return result;
    },
    /**
     * REVEAL_ENTITY — punch an exception into field visibility: grant
     * `toPlayers` sight of specific entities. Accepts explicit `entityIds` or
     * the positional form (`field`/`fieldPlayerId`/`index`/`amount` — "the top
     * N of that library"), which is resolved to concrete ids HERE and stored as
     * ids so the record survives reorders. Pure data in, pure data out: the
     * engine doesn't know what a reveal MEANS — playerView consumes the store,
     * the DSL decides when to reveal and conceal. Revealing nothing (empty
     * range/ids) is a no-op, and already-present entries are not duplicated.
     */
    REVEAL_ENTITY: (state, action, dsl) => {
        const { toPlayers, entityIds, field, fieldPlayerId, index, amount } =
            action.payload as unknown as RevealEntityPayload;

        let ids = entityIds;
        if (!ids) {
            if (!field) {
                throw new Error('REVEAL_ENTITY failed: payload needs entityIds or a field.');
            }
            const fieldDef = dsl.fields.find(f => f.id === field);
            if (!fieldDef) {
                throw new Error(`REVEAL_ENTITY failed: Field '${field}' is not defined in DSL.`);
            }
            // NO active-player fallback (engine reducers never read turnState):
            // a per-player field's positional reveal must name its partition.
            if (fieldDef.perPlayer && !fieldPlayerId) {
                throw new Error(`REVEAL_ENTITY failed: field '${field}' is per-player — the payload must name fieldPlayerId.`);
            }
            const container = (state.fields as any)[field];
            const arr: { id: string }[] = fieldDef.perPlayer
                ? (container?.[fieldPlayerId!] ?? [])
                : (container ?? []);
            const start = index ?? 0;
            ids = arr.slice(start, start + (amount ?? 1)).map(e => e.id);
        }
        if (ids.length === 0) return state;

        const revealKey = (r: RevealEntry) =>
            `${r.entityId}|${r.toPlayers === 'all' ? '*' : [...r.toPlayers].sort().join(',')}`;
        const existing = new Set((state.reveals ?? []).map(revealKey));
        const additions = ids
            .map(entityId => ({ entityId, toPlayers }))
            .filter(r => !existing.has(revealKey(r)));
        if (additions.length === 0) return state;

        return {
            ...state,
            reveals: [...(state.reveals ?? []), ...additions]
        };
    },
    /** Retract reveals (all viewers) for the given entity ids — static field
     *  visibility governs again. The inverse of REVEAL_ENTITY. */
    CONCEAL_ENTITY: (state, action) => {
        const { entityIds } = action.payload as unknown as ConcealEntityPayload;
        if (!state.reveals?.length) return state;
        const drop = new Set(entityIds);
        const next = state.reveals.filter(r => !drop.has(r.entityId));
        if (next.length === state.reveals.length) return state;
        return { ...state, reveals: next };
    },
    // Stamp (or clear) an entity's own visibility override — its face-down
    // state. Unlike REVEAL/CONCEAL (which add per-viewer sight in a side store)
    // this writes the entity itself, so the override travels with it through
    // zone moves until explicitly changed. Same missing-entity policy as
    // MODIFY_ENTITY_COUNTER: a bad id is a bug, not a race to swallow.
    SET_ENTITY_VISIBILITY: (state, action) => {
        const { entityId, visibility } = action.payload as unknown as SetEntityVisibilityPayload;
        if (!findEntity(state, entityId)) {
            throw new Error(`SET_ENTITY_VISIBILITY failed: Entity '${entityId}' not found in state.`);
        }
        return updateEntityInState(state, entityId, (entity) => {
            const next = { ...entity } as typeof entity & { visibility?: EntityVisibility };
            if (visibility === null || visibility === undefined) delete next.visibility;
            else next.visibility = visibility;
            return next;
        });
    },
    MODIFY_COUNTER: (state, action, dsl) => {
        const { counterId, playerId, operation, value } = action.payload as unknown as ModifyCounterPayload;

        const counterDef = dsl.counters.find(c => c.id === counterId);
        if (!counterDef) {
            throw new Error(`MODIFY_COUNTER failed: Counter '${counterId}' is not defined in DSL.`);
        }

        // 'add' is RELATIVE (spec §4.1a: cumulative math uses relative add, never
        // an absolute set computed from a snapshot). The engine leans on JS `+`
        // directly — numbers sum, strings concatenate (canonical, spec §2.1) — and
        // supplies only the type-correct identity for an unset counter, plus a loud
        // type check: `5 + 'R'` would otherwise silently corrupt a numeric counter
        // to '5R', and 'add' on a boolean/player counter is always a bug.
        if (operation === 'add') {
            const expected = counterDef.type === 'string' ? 'string'
                : counterDef.type === 'number' ? 'number' : null;
            if (expected === null || typeof value !== expected) {
                throw new Error(
                    `MODIFY_COUNTER failed: 'add' on ${counterDef.type} counter '${counterId}' ` +
                    `requires a ${expected ?? 'number or string'} value, got ${typeof value}.`
                );
            }
        }
        const empty = counterDef.type === 'string' ? '' : 0;

        const nextCounters = { ...state.counters };
        if (counterDef.perPlayer) {
            // NO active-player fallback: engine reducers never read turnState
            // (per-player addressing is explicit payload data — a queued action
            // resolving after a turn/phase boundary must not silently retarget).
            // A DSL wanting active-player ergonomics defaults playerId at EMIT
            // time in its writes facade, where the author's state is the state.
            if (!playerId) {
                throw new Error(`MODIFY_COUNTER failed: Counter '${counterId}' is per-player — the payload must name playerId.`);
            }
            const currentVal = state.counters[counterId]?.[playerId] ?? empty;
            nextCounters[counterId] = {
                ...state.counters[counterId],
                [playerId]: operation === 'add' ? (currentVal as any) + (value as any) : value
            };
        } else {
            const currentVal = state.counters[counterId] ?? empty;
            nextCounters[counterId] = operation === 'add' ? (currentVal as any) + (value as any) : value;
        }

        return {
            ...state,
            counters: nextCounters
        };
    },
    ADD_EFFECT: (state, action) => {
        const { effect } = action.payload as unknown as AddEffectPayload;
        if (!effect) {
            throw new Error("ADD_EFFECT failed: Missing effect object in payload.");
        }
        // Same uniqueness-by-construction rule as PLACE_ENTITY: REMOVE_EFFECT
        // filters by instanceId, so a duplicate would be erased in pairs.
        if ((state.effects || []).some(e => e.instanceId === effect.instanceId)) {
            throw new Error(
                `ADD_EFFECT failed: an effect with instanceId '${effect.instanceId}' already exists — ` +
                `a duplicate registration (two sibling mints read the same sequence?). See spec §4.1a.`
            );
        }
        return {
            ...state,
            effects: [...(state.effects || []), effect]
        };
    },
    REMOVE_EFFECT: (state, action) => {
        const { instanceId } = action.payload as unknown as RemoveEffectPayload;
        if (!state.effects) return state;
        return {
            ...state,
            effects: state.effects.filter(e => e.instanceId !== instanceId)
        };
    },
    SET_EFFECT_ORDER: (state, action) => {
        const { instanceId, order } = action.payload as unknown as SetEffectOrderPayload;
        if (!state.effects) return state;
        return {
            ...state,
            effects: state.effects.map(e => e.instanceId === instanceId ? { ...e, order } : e)
        };
    },
    MODIFY_ENTITY_COUNTER: (state, action) => {
        const { entityId, counterKey, operation, value } = action.payload as unknown as ModifyEntityCounterPayload;

        // Same error policy as MOVE/REMOVE_ENTITY: a missing entity is a bug in
        // the emitting code, not a race to swallow (this reducer used to no-op
        // silently — a typo'd id made the write vanish without a trace). An
        // action that can legitimately race an entity's departure belongs in a
        // guarded DSL action, whose guard rejection FIZZLES visibly instead.
        if (!findEntity(state, entityId)) {
            throw new Error(`MODIFY_ENTITY_COUNTER failed: Entity '${entityId}' not found in state.`);
        }
        // Payload-shape strictness (approved hardening 2026-07-11): a typo'd or
        // missing payload key used to land the write on counters['undefined']
        // silently — the same vanishing-write disease the entity check above
        // cures. Purely STRUCTURAL validation (game-agnostic): key/operation/
        // value are checked by shape, never content — counter semantics stay
        // the DSL's business.
        if (typeof counterKey !== 'string' || counterKey === '') {
            throw new Error(`MODIFY_ENTITY_COUNTER failed: payload.counterKey must be a non-empty string (got ${JSON.stringify(counterKey)}). Check the payload key names.`);
        }
        if (operation !== 'add' && operation !== 'set') {
            throw new Error(`MODIFY_ENTITY_COUNTER failed: payload.operation must be 'add' or 'set' (got ${JSON.stringify(operation)}).`);
        }
        if (value === undefined) {
            throw new Error(`MODIFY_ENTITY_COUNTER failed: payload.value is required (counter '${counterKey}').`);
        }
        return updateEntityInState(state, entityId, (entity) => {
            const nextCounters = { ...entity.counters };
            if (operation === 'add') {
                // Mirrors MODIFY_COUNTER's add policy: numbers sum, strings
                // concatenate; the identity for an unset counter is TYPE-CORRECT
                // (0 + 'R' would otherwise corrupt to '0R'); add on any other
                // type is always a bug.
                if (typeof value !== 'number' && typeof value !== 'string') {
                    throw new Error(`MODIFY_ENTITY_COUNTER failed: 'add' needs a number or string value (counter '${counterKey}', got ${typeof value}).`);
                }
                const current = nextCounters[counterKey] ?? (typeof value === 'string' ? '' : 0);
                if (typeof current !== typeof value) {
                    throw new Error(`MODIFY_ENTITY_COUNTER failed: 'add' type mismatch on '${counterKey}' (${typeof value} onto ${typeof current}).`);
                }
                nextCounters[counterKey] = (current as number) + (value as number);
            } else {
                nextCounters[counterKey] = value;
            }
            return {
                ...entity,
                counters: nextCounters
            };
        });
    }
};

/**
 * Action types owned by the engine — the registry's own keys plus the
 * specially-dispatched `MOVE_TO_NEXT_PHASE`. Derived from `engineActionRegistry`
 * so it can never drift out of sync. `validateDsl` rejects any DSL game action
 * that would shadow one of these.
 */
const RESERVED_ACTION_TYPES = new Set<string>([...Object.keys(engineActionRegistry), 'MOVE_TO_NEXT_PHASE']);

/**
 * Engine-emitted event markers that carry no reducer — they exist purely as
 * delta log entries for the turn/phase/setup lifecycle. A DSL MAY define a game
 * action with one of these names to react to the event; if it does, that handler
 * runs when the event is drained. If not, the marker is a no-op. Any *other*
 * unknown queued action type is a bug and throws, rather than being silently
 * dropped (which would leave effects unresolved). Unlike RESERVED_ACTION_TYPES
 * these are NOT forbidden to DSLs — reacting to them is a supported pattern (but
 * name player-facing actions distinctly, e.g. HEARTHSTONE_END_TURN, to avoid
 * unintentionally handling an engine event).
 */
export const ENGINE_EVENT_TYPES = new Set<string>([
    'GAME_SETUP',
    'START_TURN',
    'END_TURN',
    'MOVE_TO_NEXT_PHASE',
]);

// ─── DSL Validation ──────────────────────────────────────────────────────────
const validatedDsls = new WeakSet<object>();

/**
 * Validates a DSL definition for structural correctness. Checks for mismatched keys/IDs,
 * dangling phase/turn references, and empty turns. Throws an aggregated error if
 * any issues are found. Results are cached per DSL object reference.
 */
export function validateDsl<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
>(dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>): void {
    if (validatedDsls.has(dsl)) return;

    const errors: string[] = [];

    // 'setup' is the engine's reserved pregame phase id (the setup→play gate
    // rests the game there) — a DSL phase by that name would be unreachable
    // and ambiguous.
    if (dsl.phases['setup']) {
        errors.push("Phase id 'setup' is reserved for the engine's setup→play gate (GameDefinition.setup)");
    }

    // Check for duplicate counter IDs
    const counterIds = new Set<string>();
    for (const counter of dsl.counters) {
        if (counterIds.has(counter.id)) {
            errors.push(`Duplicate counter ID '${counter.id}'`);
        }
        counterIds.add(counter.id);
    }

    // Check for duplicate field IDs
    const fieldIds = new Set<string>();
    for (const field of dsl.fields) {
        if (fieldIds.has(field.id)) {
            errors.push(`Duplicate field ID '${field.id}'`);
        }
        fieldIds.add(field.id);
        // Visibility is function-valued (see FieldVisibility). Probe it once
        // with synthetic inputs: catches the enum-era string ('owner') and
        // functions that don't return a player list. An owner-scoped rule on a
        // GLOBAL field silently degrades to hidden (ownerId is always null) —
        // flag that too, since it's almost certainly a definition bug.
        if (field.visibility !== undefined) {
            if (typeof field.visibility !== 'function') {
                errors.push(`Field '${field.id}' visibility must be a function (players, ownerId) => string[] — use the visibleToAll/visibleToOwner/visibleToNone helpers`);
            } else {
                const probePlayers = ['__probe_1__', '__probe_2__'];
                if (!Array.isArray(field.visibility(probePlayers, field.perPlayer ? probePlayers[0]! : null))) {
                    errors.push(`Field '${field.id}' visibility must return a player id array`);
                } else if (!field.perPlayer
                    && field.visibility(probePlayers, null).length === 0
                    && field.visibility(probePlayers, probePlayers[0]!).length > 0) {
                    errors.push(`Field '${field.id}' visibility is owner-scoped but the field is not perPlayer — a global field has no owner, so nobody would ever see it`);
                }
            }
        }
    }

    // Check if keys match values' IDs for phases, turns, and gameActions
    for (const [key, phase] of Object.entries(dsl.phases)) {
        if (key !== phase.id) {
            errors.push(`Phase key '${key}' does not match phase.id '${phase.id}'`);
        }
    }

    for (const [key, turn] of Object.entries(dsl.turns)) {
        if (key !== turn.id) {
            errors.push(`Turn key '${key}' does not match turn.id '${turn.id}'`);
        }
    }

    for (const [key, action] of Object.entries(dsl.gameActions)) {
        if (key !== action.id) {
            errors.push(`Game action key '${key}' does not match action.id '${action.id}'`);
        }
        if (RESERVED_ACTION_TYPES.has(key)) {
            errors.push(`Game action '${key}' collides with a built-in engine action and would be shadowed`);
        }
    }

    // Card/entity map keys must match their definition's id (they are looked up
    // by key during hydration, but referenced by id elsewhere).
    for (const [key, card] of Object.entries(dsl.cards ?? {})) {
        const id = (card as { id?: string }).id;
        if (id !== undefined && key !== id) {
            errors.push(`Card key '${key}' does not match card.id '${id}'`);
        }
    }
    for (const [key, entity] of Object.entries(dsl.entities ?? {})) {
        const id = (entity as { id?: string }).id;
        if (id !== undefined && key !== id) {
            errors.push(`Entity key '${key}' does not match entity.id '${id}'`);
        }
    }

    // Check phase references in turns
    for (const turn of Object.values(dsl.turns)) {
        if (turn.phases.length === 0) {
            errors.push(`Turn '${turn.id}' has no phases`);
        }
        for (const pId of turn.phases) {
            if (!(pId in dsl.phases)) {
                errors.push(`Turn '${turn.id}' references undefined phase '${pId}'`);
            }
        }
    }

    // Check initialTurnId references a defined turn
    if (dsl.initialTurnId && !(dsl.initialTurnId in dsl.turns)) {
        errors.push(`initialTurnId '${dsl.initialTurnId}' references undefined turn`);
    }

    // Check initialPhaseId references a defined phase
    if (dsl.initialPhaseId && !(dsl.initialPhaseId in dsl.phases)) {
        errors.push(`initialPhaseId '${dsl.initialPhaseId}' references undefined phase`);
    }

    if (errors.length > 0) {
        throw new Error(`DSL validation failed:\n${errors.map(e => `  - ${e}`).join('\n')}`);
    }

    validatedDsls.add(dsl);
}
