import seedrandom from 'seedrandom';
import { GameState, GameDefinition, HydratedEntity, RandomSpec, FieldDefinition } from './types.js';

// ─── Structural-sharing deep freeze ──────────────────────────────────────────
export function deepFreeze<T>(obj: T): T {
    if (obj === null || typeof obj !== 'object') {
        return obj;
    }
    // Already-frozen subtrees are shared, unchanged structure from a prior state
    // (structural sharing). Skipping them makes each freeze O(changed nodes)
    // instead of O(entire state) — important for MCTS-style per-node simulation.
    if (Object.isFrozen(obj)) {
        return obj;
    }
    Object.freeze(obj);
    Object.keys(obj).forEach(key => {
        const value = (obj as Record<string, unknown>)[key];
        deepFreeze(value);
    });
    return obj;
}

/**
 * Produces a single deterministic random draw from a seed + nonce.
 *
 * Each draw is a pure function of `(seed, nonce)`: it seeds a fresh generator
 * with `${seed}-${nonce}` and takes one sample. This is the sole source of
 * randomness in the engine — there is no stateful provider. Callers advance the
 * nonce by one per draw so successive draws differ (see the `GENERATE_RANDOM`
 * reducer). Exported so DSL tests can predict engine rolls.
 */
export function drawRandom(seed: string, nonce: number, spec: RandomSpec): number {
    const f = seedrandom(`${seed}-${nonce}`)();
    if (spec.mode === 'int') {
        const { min, max } = spec;
        if (max < min) {
            throw new Error(`GENERATE_RANDOM: int spec requires max >= min, got min=${min}, max=${max}`);
        }
        return Math.floor(f * (max - min + 1)) + min;
    }
    return f;
}

/**
 * Setup-time randomness. `onSetup` builds the starting state directly (it does not
 * go through the action queue), so it cannot use `GENERATE_RANDOM`. These helpers
 * let it draw deterministically from `state.seed`/`state.nonce` and hand back the
 * advanced nonce, which the DSL then persists on the state it returns — keeping
 * setup draws from colliding with the game's first `GENERATE_RANDOM`. Both are
 * pure `(seed, nonce, …) → { …, nonce }`; the seed never changes, only the nonce.
 *
 * Draw one value and get the next nonce. Thread it for custom setup randomness.
 */
export function drawRandomDuringSetup(
    seed: string,
    nonce: number,
    spec: RandomSpec
): { value: number; nonce: number } {
    return { value: drawRandom(seed, nonce, spec), nonce: nonce + 1 };
}

/**
 * Deterministic Fisher–Yates shuffle. Returns a new shuffled array (the input is
 * not mutated) and the advanced nonce (one draw per swap → `array.length - 1`
 * draws). This is the ergonomic setup helper — it counts its own draws, so the
 * caller can't miscount the nonce.
 */
export function shuffle<T>(seed: string, nonce: number, array: T[]): { shuffled: T[]; nonce: number } {
    const shuffled = [...array];
    let n = nonce;
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = drawRandom(seed, n++, { mode: 'int', min: 0, max: i });
        const tmp = shuffled[i]!;
        shuffled[i] = shuffled[j]!;
        shuffled[j] = tmp;
    }
    return { shuffled, nonce: n };
}

// ─── Entity Location ─────────────────────────────────────────────────────────────

export interface EntityLocation<TCardDef, TEntityDef> {
    entity: HydratedEntity<TCardDef> | HydratedEntity<TEntityDef>;
    fieldName: string;
    playerId: string | null;
}

/**
 * Utility function to locate any entity (card or player hero) anywhere in the game state.
 * Returns the entity instance, its field name, and the player owner (or null if global).
 */
export function findEntity<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    entityId: string
): EntityLocation<TCardDef, TEntityDef> | null {
    for (const fieldName of Object.keys(state.fields)) {
        const fieldVal = (state.fields as Record<string, unknown>)[fieldName];
        if (Array.isArray(fieldVal)) {
            const found = (fieldVal as (HydratedEntity<TCardDef> | HydratedEntity<TEntityDef>)[]).find(item => item && item.id === entityId);
            if (found) {
                return { entity: found, fieldName, playerId: null };
            }
        } else if (fieldVal && typeof fieldVal === 'object') {
            for (const playerId of Object.keys(fieldVal)) {
                const arr = (fieldVal as Record<string, unknown>)[playerId];
                if (Array.isArray(arr)) {
                    const found = (arr as (HydratedEntity<TCardDef> | HydratedEntity<TEntityDef>)[]).find(item => item && item.id === entityId);
                    if (found) {
                        return { entity: found, fieldName, playerId };
                    }
                }
            }
        }
    }
    return null;
}

/**
 * Engine utility to retrieve the fully merged behavior of a card *template*,
 * by its id. Looks up the template from `dsl.cards`, merges its `cardTypes`
 * prototype (if any) via plain object spread, and returns the result. Prefer
 * this over building a throwaway hydrated instance just to look a template up.
 *
 * Memoized per (dsl, templateId): this is the hottest lookup in the system
 * (every guard, every stat-fold per modifier, every SBA sweep), and the merge
 * result is immutable for a given dsl object. The cache keys on the CARD
 * DEFINITION OBJECT too, so an init-time compile pass that replaces an entry
 * in `dsl.cards` (liftInlineAbilities-style) misses cleanly rather than
 * serving a stale merge.
 */
const behaviorCache = new WeakMap<object, Map<string, { def: object; merged: unknown }>>();

export function getBehaviorByTemplateId<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    templateId: string
): TCardDef {
    const ownDef = dsl.cards?.[templateId];
    if (!ownDef) {
        throw new Error(`Card definition not found for template '${templateId}'`);
    }

    let perDsl = behaviorCache.get(dsl);
    if (!perDsl) {
        perDsl = new Map();
        behaviorCache.set(dsl, perDsl);
    }
    const cached = perDsl.get(templateId);
    if (cached && cached.def === ownDef) return cached.merged as TCardDef;

    // A card may declare several types (`types: ['artifact', 'creature']`) —
    // prototypes merge in declaration order (primary first, later entries
    // override earlier ones), own def last. Scalar `type` remains the
    // single-type shorthand; a DSL picks one convention and keeps to it.
    const declared = ownDef as { type?: string; types?: string[] };
    const cardTypes = declared.types ?? (declared.type !== undefined ? [declared.type] : []);
    let proto: Partial<TCardDef> = {};
    for (const t of cardTypes) proto = { ...proto, ...(dsl.cardTypes?.[t] ?? {}) };
    // The merged behavior is SHARED across every caller and every game using
    // this dsl object — freeze it so "never mutate a shared card def" is
    // enforced, not conventional. Shallow on purpose: nested values are the
    // original def's own references, which this cache does not own.
    const merged = Object.freeze({ ...proto, ...ownDef }) as TCardDef;
    perDsl.set(templateId, { def: ownDef, merged });
    return merged;
}

/**
 * Engine utility to retrieve the fully merged behavior of a card *instance*
 * (keyed by its `entityId` template). Thin wrapper over {@link getBehaviorByTemplateId}.
 */
export function getCardBehavior<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    card: HydratedEntity<TCardDef>
): TCardDef {
    return getBehaviorByTemplateId(dsl, card.entityId);
}

// ─── Immutable entity/field helpers ──────────────────────────────────────────

/**
 * Pure helper to update an entity deep inside a frozen GameState by shallow-copying paths.
 */
export function updateEntityInState<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    entityId: string,
    updateFn: (entity: any) => any
): GameState<TCounters, TFields, TCardDef, TEntityDef> {
    const loc = findEntity(state, entityId);
    if (!loc) return state;

    const nextFields = { ...state.fields } as any;
    const fieldData = nextFields[loc.fieldName];

    if (Array.isArray(fieldData)) {
        nextFields[loc.fieldName] = fieldData.map((e: any) => {
            if (e.id === entityId) {
                return updateFn(e);
            }
            return e;
        });
    } else if (fieldData && loc.playerId) {
        const playerField = fieldData[loc.playerId];
        if (Array.isArray(playerField)) {
            nextFields[loc.fieldName] = {
                ...fieldData,
                [loc.playerId]: playerField.map((e: any) => {
                    if (e.id === entityId) {
                        return updateFn(e);
                    }
                    return e;
                })
            };
        }
    }

    return {
        ...state,
        fields: nextFields
    };
}

/**
 * Inserts an entity into a destination field (per-player or global), at `index`
 * or appended. Mutates the passed `fields` object, which must be a fresh shallow
 * copy of `state.fields`. Shared by the MOVE_ENTITY (relocate) and PLACE_ENTITY
 * (introduce) reducers so their insertion semantics can never diverge.
 */
export function insertEntityIntoField(
    fields: Record<string, any>,
    destFieldDef: FieldDefinition,
    entity: unknown,
    targetPlayerId: string | null | undefined,
    index: number | undefined
): void {
    if (destFieldDef.perPlayer) {
        if (!targetPlayerId) {
            throw new Error(`Field '${destFieldDef.id}' is per-player, but no playerId could be determined.`);
        }
        const destFieldData = fields[destFieldDef.id] || {};
        const targetArray = [...(destFieldData[targetPlayerId] || [])];
        if (typeof index === 'number') targetArray.splice(index, 0, entity);
        else targetArray.push(entity);
        fields[destFieldDef.id] = { ...destFieldData, [targetPlayerId]: targetArray };
    } else {
        const targetArray = [...(fields[destFieldDef.id] || [])];
        if (typeof index === 'number') targetArray.splice(index, 0, entity);
        else targetArray.push(entity);
        fields[destFieldDef.id] = targetArray;
    }
}
