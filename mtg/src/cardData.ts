/**
 * The MTG card-data layer: JSON card definitions + the helper registry +
 * the loader that turns them into runtime MtgCardDefs.
 *
 * THE LAWS OF THIS LAYER (2026-07-12 DSL-shape decisions):
 *
 * 1. NO CODE IN THE JSON — EVER. card.json holds only serializable data and
 *    name-references into the helper registry. There is no inline-expression
 *    escape hatch and none may be added; bespoke behavior lives in a colocated
 *    `hooks.ts` next to the card.json, whose exports are merged by the loader.
 *    This keeps every card.json fully machine-readable (analyzer, lints,
 *    pipeline, community validation) — the property the rule exists to protect.
 *
 * 2. SINGLE OWNERSHIP PER FIELD. A field comes from card.json OR from
 *    hooks.ts, never both — the loader throws on collision. Hooks plug into
 *    empty slots; they never override or wrap declared data.
 *
 * 3. REFS RESOLVE OR THROW, AT LOAD TIME. A dangling helper name is a startup
 *    crash naming the card and field, not a runtime surprise.
 *
 * Ref forms (only in REF_FIELDS — elsewhere a '$' object is an error):
 *   "validateTargets": "targetCreatureOrPlayer"            → registry value used as-is
 *   "resolveEffect": { "$": "damageAnyTarget", "args": [3] } → registry FACTORY called
 *     with the JSON args; the returned function becomes the field.
 *
 * TS/JSON coexistence: cards/index.ts registers classic `card.ts` defs and
 * `loadMtgCard(json, hooks?)` results side by side — migration is incremental
 * (strangler fig), and both shapes satisfy MtgCardDef at runtime.
 */
import { MtgCardDef } from './types.js';
import {
    damageAnyTarget,
    expireSourceNotOnBattlefield,
    sorcerySpeed,
    targetCreature,
    targetCreatureCardInGraveyard,
    targetCreatureOrPlaneswalker,
    targetCreatureOrPlayer,
    targetStackSpell,
} from './utils.js';
import {
    animationLand, checkland, dualLand, fastland, fetchland, horizonLand, painland,
    shockland, slowland, surveilLand, templeLand, triome, vergeLand,
} from './cards/shared/lands.js';
import { equipmentDef, talismanDef } from './cards/shared/builders.js';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** A name-reference into the helper registry (see ref forms above). */
export type HelperRef = string | { $: string; args?: JsonValue[] };

/**
 * The serializable shape of a card.json. Deliberately loose at the TS level
 * (JSON files type-check structurally on import); the loader enforces the
 * invariants that matter, and schema validation is the planned tightening.
 */
export interface MtgCardData {
    id: string;
    name: string;
    types: string[];
    [field: string]: JsonValue | undefined;
}

/** Function-typed MtgCardDef fields that a card.json may satisfy via HelperRef.
 *  Grown as migration reaches each shape — additions are one-line. */
const REF_FIELDS = new Set([
    'validateCast', 'validateTargets', 'validateOptions',
    'resolveEffect', 'resolveSpell', 'handleDeath',
]);

const helperRegistry = new Map<string, unknown>();

/** Register named helpers (values OR factories) for card.json refs to resolve
 *  against. Re-registering the same value is a no-op; a name collision with a
 *  DIFFERENT value throws — the registry is a namespace, not a patch table. */
export function registerMtgHelpers(helpers: Record<string, unknown>): void {
    for (const [name, value] of Object.entries(helpers)) {
        const existing = helperRegistry.get(name);
        if (existing !== undefined && existing !== value) {
            throw new Error(`registerMtgHelpers: '${name}' is already registered with a different value.`);
        }
        helperRegistry.set(name, value);
    }
}

function isFactoryRef(value: unknown): value is { $: string; args?: JsonValue[] } {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        && typeof (value as { $?: unknown }).$ === 'string';
}

function resolveHelperRef(cardId: string, field: string, ref: HelperRef): unknown {
    const name = typeof ref === 'string' ? ref : ref.$;
    const helper = helperRegistry.get(name);
    if (helper === undefined) {
        throw new Error(`Card '${cardId}' field '${field}': no registered helper named '${name}'.`);
    }
    if (typeof ref === 'string') return helper;
    if (typeof helper !== 'function') {
        throw new Error(`Card '${cardId}' field '${field}': helper '${name}' is not callable but was given args.`);
    }
    return (helper as (...args: JsonValue[]) => unknown)(...(ref.args ?? []));
}

/** Whole-card factory form: the entire def is one registered-factory call
 *  (`{"$card": "fetchland", "args": ["arid_mesa", "Arid Mesa", {…}]}`) —
 *  the land/equipment cycles. Factory cards take no hooks by definition
 *  (bespoke behavior in a cycle card means it isn't the cycle anymore). */
export interface MtgCardFactoryData { $card: string; args?: JsonValue[]; }
export type MtgCardJson = MtgCardData | MtgCardFactoryData;

function isCardFactoryData(data: MtgCardJson): data is MtgCardFactoryData {
    return typeof (data as MtgCardFactoryData).$card === 'string';
}

/**
 * Assemble a runtime MtgCardDef from a card.json object and the card's
 * optional colocated hooks module (every export of which is a card field).
 */
export function loadMtgCard(data: MtgCardJson, hooks?: Record<string, unknown>): MtgCardDef {
    if (isCardFactoryData(data)) {
        if (hooks) throw new Error(`Factory card '${data.$card}' cannot take a hooks module.`);
        const factory = helperRegistry.get(data.$card);
        if (typeof factory !== 'function') {
            throw new Error(`Card factory '${data.$card}' is not a registered callable helper.`);
        }
        return (factory as (...a: JsonValue[]) => MtgCardDef)(...(data.args ?? []));
    }
    return loadMtgCardData(data, hooks);
}

function loadMtgCardData(data: MtgCardData, hooks?: Record<string, unknown>): MtgCardDef {
    const out: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(data)) {
        if (value === undefined) continue;
        if (REF_FIELDS.has(field)) {
            out[field] = resolveHelperRef(data.id, field, value as HelperRef);
        } else {
            if (isFactoryRef(value)) {
                throw new Error(`Card '${data.id}' field '${field}': helper refs are only legal in [${[...REF_FIELDS].join(', ')}].`);
            }
            out[field] = value;
        }
    }
    if (hooks) {
        for (const [field, value] of Object.entries(hooks)) {
            if (field in out) {
                throw new Error(`Card '${data.id}': field '${field}' is declared in card.json AND exported by hooks.ts — single ownership violated.`);
            }
            out[field] = value;
        }
    }
    for (const required of ['id', 'name', 'types'] as const) {
        if (out[required] === undefined) throw new Error(`Card '${data.id ?? '<missing id>'}': required field '${required}' is absent.`);
    }
    return out as unknown as MtgCardDef;
}

// The starter standard library — the helpers the corpus uses in ref position,
// registered as migration reaches them (analyzer's helper table is the queue).
registerMtgHelpers({
    damageAnyTarget,
    expireSourceNotOnBattlefield,
    sorcerySpeed,
    targetCreature,
    targetCreatureCardInGraveyard,
    targetCreatureOrPlaneswalker,
    targetCreatureOrPlayer,
    targetStackSpell,
});

// Whole-card factories (the proto-DSL land/equipment cycles) for the $card form.
registerMtgHelpers({
    animationLand, checkland, dualLand, equipmentDef, fastland, fetchland,
    horizonLand, painland, shockland, slowland, surveilLand, talismanDef,
    templeLand, triome, vergeLand,
});
