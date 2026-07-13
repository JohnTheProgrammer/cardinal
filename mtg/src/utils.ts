import { GameDefinition, GameState, GameAction, HydratedEntity, Effect } from '@cardinal/engine/engine/types.js';
import { createPriorityPhase, createPriorityAction, createStackPriorityAction, foldStatModifiers, modifierAppliesTo, sweepEffects, collectTriggerFirings, sweepGameOver, gameOverError, mintFromSeq, mintTokens, drawTopCard, registerEntityEffects, ApnapStep, ApnapTriggerPolicy, emitApnapTriggerSteps, createOrderTriggersChoice, pendingChoice as sharedPendingChoice, pendingChoiceError as sharedPendingChoiceError, postChoice as sharedPostChoice, ReplacementBehavior } from '@cardinal/engine/dsls/shared.js';
import {
    modifyEntityCounter, removeEntity, internalOnly,
    findEntity, getCardBehavior, getBehaviorByTemplateId, shuffle, addModifier, addTrigger,
    addEffect, removeEffect, revealEntity, concealEntity, visibleToOwner, visibleToNone,
    shuffleField as shuffleFieldAction,
} from '@cardinal/engine/engine/index.js';
import { modifyCounter, moveEntity, placeEntity } from './writes.js';
import { MtgInstanceCounters, MtgCardDef, MtgAbilityDef, MtgChoiceDef, MtgEntityDef, MtgCardInstance, MtgEntityInstance, abilityTemplateId, choiceTemplateId, PERMANENT_TYPES, isPermanentType, MtgCounters, MtgFields } from './types.js';
import { MtgDsl, getMtgDsl } from './dsl-ref.js';

// ─── Mana payment ────────────────────────────────────────────────────────────

/**
 * Attempts to pay `cost` (e.g. '1R', '2UU') from a floating pool (e.g. 'RRU').
 * Returns the remaining pool, or null if the cost can't be paid. Colored
 * requirements are matched first; generic is then paid left-to-right from what
 * remains — a deterministic simplification of the player's payment choice, which
 * only matters for multicolor pools and can be promoted to a choice later.
 */
export function payMana(pool: string, cost: string): string | null {
    // Hybrid pips: try every concrete assignment, first payable wins.
    if (cost.includes('(')) {
        for (const variant of expandHybridCosts(cost)) {
            const paid = payMana(pool, variant);
            if (paid !== null) return paid;
        }
        return null;
    }
    const remaining = pool.split('');
    let generic = 0;
    const colored: string[] = [];
    let digits = '';
    for (const ch of cost) {
        if (ch >= '0' && ch <= '9') { digits += ch; continue; }
        if (digits) { generic += parseInt(digits, 10); digits = ''; }
        colored.push(ch);
    }
    if (digits) generic += parseInt(digits, 10);

    for (const color of colored) {
        const i = remaining.indexOf(color);
        if (i === -1) return null;
        remaining.splice(i, 1);
    }
    if (remaining.length < generic) return null;
    spendGeneric(remaining, generic);
    return remaining.join('');
}

/** Remove `n` chars from a pool to pay GENERIC cost, colorless ('C') first —
 *  colorless can never pay a colored pip, so spending it on generic is always
 *  weakly optimal (keeps the deterministic-payment simplification honest now
 *  that artifacts put 'C' in pools); remaining need is met left-to-right. */
function spendGeneric(pool: string[], n: number): void {
    while (n > 0) {
        const i = pool.indexOf('C');
        pool.splice(i === -1 ? 0 : i, 1);
        n--;
    }
}

/**
 * Pay `cost` drawing from a RESTRICTED pool first, then the general pool —
 * colored requirements then generic, restricted-first at each step (spending
 * the less-flexible mana first is strictly optimal, keeping the deterministic
 * payment simplification honest). Returns both remaining pools, or null.
 */
export function payTwoPools(
    restricted: string,
    general: string,
    cost: string
): { restricted: string; general: string } | null {
    if (cost.includes('(')) {
        for (const variant of expandHybridCosts(cost)) {
            const paid = payTwoPools(restricted, general, variant);
            if (paid !== null) return paid;
        }
        return null;
    }
    const p = parseCost(cost);
    const r = restricted.split('');
    const g = general.split('');
    for (const color of p.colored) {
        let i = r.indexOf(color);
        if (i !== -1) { r.splice(i, 1); continue; }
        i = g.indexOf(color);
        if (i === -1) return null;
        g.splice(i, 1);
    }
    let generic = p.generic;
    const fromRestricted = Math.min(generic, r.length);
    r.splice(0, fromRestricted);
    generic -= fromRestricted;
    if (g.length < generic) return null;
    spendGeneric(g, generic);
    return { restricted: r.join(''), general: g.join('') };
}

/**
 * Pay `cost` across N ORDERED pools (most-restricted first; the LAST pool is
 * the general one, where generic spends colorless-first). Colored pips and
 * generic both drain earlier pools before later ones — spending the less
 * flexible mana first is weakly optimal, keeping the deterministic-payment
 * simplification honest. Returns each pool's exact remainder, or null.
 * payTwoPools is the two-pool wrapper; CAST's executor uses three
 * (creature-restricted, artifact-restricted, general) since Mishra's
 * Workshop joined Rockface Village.
 */
export function payPools(pools: string[], cost: string): string[] | null {
    if (cost.includes('(')) {
        for (const variant of expandHybridCosts(cost)) {
            const paid = payPools(pools, variant);
            if (paid !== null) return paid;
        }
        return null;
    }
    const p = parseCost(cost);
    const arrs = pools.map(x => x.split(''));
    for (const color of p.colored) {
        let found = false;
        for (const arr of arrs) {
            const i = arr.indexOf(color);
            if (i !== -1) { arr.splice(i, 1); found = true; break; }
        }
        if (!found) return null;
    }
    let generic = p.generic;
    for (let k = 0; k < arrs.length - 1 && generic > 0; k++) {
        const take = Math.min(generic, arrs[k]!.length);
        arrs[k]!.splice(0, take);
        generic -= take;
    }
    const general = arrs[arrs.length - 1]!;
    if (general.length < generic) return null;
    spendGeneric(general, generic);
    return arrs.map(a => a.join(''));
}

/**
 * Reentrancy guard for the layer-4 type fold. An anthem's `matchTarget` may read
 * the LIVE types/subtypes of a permanent to which that same anthem (or a cyclic
 * peer) applies — Kaito's own emblem matching "Ninjas you control" against the
 * Ninja Kaito animates himself into. Folding then re-enters itself forever. On
 * reentry for an instance already mid-fold, we return its BASE (printed)
 * characteristics — the faithful analogue of MTG freezing layer-4 types before a
 * later dependency reads them (CR 613.7). One shared set covers both types and
 * subtypes so a types↔subtypes cross-cycle is caught too. The set is push/pop
 * balanced within a single synchronous fold (try/finally), so it never persists
 * across calls and is not observable state — purity/determinism preserved.
 */
const typeFoldInProgress = new Set<string>();

/** LIVE card types (layer 4 fold over the template types — creature-land
 *  animation, Kaito's planeswalker→creature CDA). Safe to call from a
 *  modifier's matchTarget: a reentrant read of the SAME instance returns its
 *  printed base (see typeFoldInProgress). */
export function currentTypes(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance
): string[] {
    // A face-down permanent is a vanilla creature (CR 708.2): its BASE is
    // ['creature'] with no name/subtypes, BEFORE any layer-4 fold — so an
    // animate/type-change effect still applies on top, but the real card's
    // printed types never show through while it is face down.
    const base = instance.counters?.faceDown === true
        ? ['creature']
        : getCardBehavior(getMtgDsl(), instance).types;
    if (typeFoldInProgress.has(instance.id)) return base;
    typeFoldInProgress.add(instance.id);
    try {
        let types = base;
        for (const { eff, behavior } of applicableModifiers(state, instance)) {
            if (behavior.modifyTypes) types = behavior.modifyTypes(types, state, instance, eff);
        }
        return types;
    } finally {
        typeFoldInProgress.delete(instance.id);
    }
}

/** LIVE subtypes: template + a Multiversal-Passage-style chosen type
 *  (counters.chosenType REPLACES the printed list) + layer-4 grants
 *  (Urborg/Yavimaya, Kaito's Ninja). Reentrancy-guarded like currentTypes. */
export function currentSubtypes(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance
): string[] {
    const chosen = instance.counters?.chosenType as string | undefined;
    // Face down = no subtypes (a vanilla 2/2), BEFORE the layer-4 fold.
    // Instance-first base (mirrors calculatePower): a COPY TOKEN with a printed
    // subtype override (Superior Spider-Man's "4/4 Spider Human Hero in addition
    // to his other types") carries its own `subtypes`; fall back to the template.
    const base = instance.counters?.faceDown === true
        ? []
        : (chosen ? [chosen] : (((instance as unknown as Record<string, unknown>).subtypes as string[] | undefined) ?? getCardBehavior(getMtgDsl(), instance).subtypes ?? []));
    if (typeFoldInProgress.has(instance.id)) return base;
    typeFoldInProgress.add(instance.id);
    try {
        let subtypes = base;
        for (const { eff, behavior } of applicableModifiers(state, instance)) {
            if (behavior.modifySubtypes) subtypes = behavior.modifySubtypes(subtypes, state, instance, eff);
        }
        // Changeling / "all creature types" (CR 702.73a — Mutavault): the
        // '*' sentinel expands to every creature type the REGISTRY knows
        // (an engine-expressible tribal check can only name a type some
        // def carries; the sentinel itself stays in the list so authored
        // free-text checks can also match it via hasSubtypeNow).
        if (subtypes.includes('*')) {
            return [...new Set([...subtypes, ...allKnownCreatureTypes()])];
        }
        return subtypes;
    } finally {
        typeFoldInProgress.delete(instance.id);
    }
}

/** Every creature subtype any registered def carries — the materialization
 *  universe for the '*' all-creature-types sentinel. Built once per process
 *  (the registry is fixed at module init). */
let ALL_CREATURE_TYPES_CACHE: string[] | null = null;
export function allKnownCreatureTypes(): string[] {
    if (ALL_CREATURE_TYPES_CACHE) return ALL_CREATURE_TYPES_CACHE;
    const out = new Set<string>();
    for (const def of Object.values(getMtgDsl().cards ?? {})) {
        if (!def.types.includes('creature')) continue;
        for (const st of def.subtypes ?? []) out.add(st);
    }
    ALL_CREATURE_TYPES_CACHE = [...out].sort();
    return ALL_CREATURE_TYPES_CACHE;
}

/** Does this permanent have `type` RIGHT NOW — the membership chokepoint
 *  that honors the '*' all-creature-types sentinel even for a type no def
 *  carries (Cavern's free-text chosen type meeting a changeling). */
export function hasSubtypeNow(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance,
    type: string
): boolean {
    const subs = currentSubtypes(state, instance);
    return subs.includes(type) || subs.includes('*');
}

/** Is this battlefield permanent a creature RIGHT NOW (layer 4 included)? */
export function isCreatureNow(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance
): boolean {
    return currentTypes(state, instance).includes('creature');
}

const BASIC_TYPE_COLOR: Record<string, string> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };

// ─── Cross-card ability GRAFT + any-color-for-abilities — the declarative
// `graftsExiledAbilities` / `anyColorForAbilities` flags (first client: Agatha's
// Soul Cauldron). All resolution-time, no stored effect rows; consulted by
// ACTIVATE_ABILITY + manaOptionsFor. Keyed off the flag via getCardBehavior,
// never an entityId — a new card gets the mechanic with zero core edits. ───────

/** The live permanents `pid` controls carrying `graftsExiledAbilities` (abilities
 *  not lost). A graft only flows from a flag-source still on the battlefield with
 *  its abilities intact. */
export function activeGraftSources(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string
): MtgCardInstance[] {
    return (state.fields.battlefield[pid] || []).filter(c =>
        c.counters?.abilitiesLost !== true
        && getCardBehavior(getMtgDsl(), c).graftsExiledAbilities !== undefined);
}

/** The graft DONOR pool for `pid`: distinct TEMPLATE ids for the cards (in any
 *  exile zone) stamped `exiledWith` a live graft-source `pid` controls whose
 *  printed types cover that source's `donorTypes`. "Exiled with ~" ties to the
 *  specific object — a new source does not inherit another's exiles, so we match
 *  the live source's instance id. */
export function graftDonorTemplates(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string
): string[] {
    const flagById = new Map(activeGraftSources(state, pid).map(c =>
        [c.id, getCardBehavior(getMtgDsl(), c).graftsExiledAbilities!] as const));
    if (flagById.size === 0) return [];
    const out = new Set<string>();
    for (const p of state.players) {
        for (const c of state.fields.exile[p] || []) {
            const w = c.counters?.exiledWith;
            if (typeof w !== 'string') continue;
            const flag = flagById.get(w);
            if (!flag) continue;
            const types = getCardBehavior(getMtgDsl(), c).types;
            if (flag.donorTypes.every(t => types.includes(t))) out.add(c.entityId);
        }
    }
    return [...out];
}

/** Is `perm` (a battlefield permanent controlled by `controllerId`) a legal graft
 *  RECIPIENT — does `controllerId` control a live graft-source whose
 *  `recipientTypes` cover `perm`'s current types and whose `recipientCounter` sits
 *  on `perm` with count `>0`? The gate for the granted-ability clause; the counter
 *  check runs first so the donor scan is skipped for the common case. */
export function isGraftRecipient(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    perm: MtgCardInstance,
    controllerId: string
): boolean {
    const permTypes = currentTypes(state, perm);
    return activeGraftSources(state, controllerId).some(src => {
        const flag = getCardBehavior(getMtgDsl(), src).graftsExiledAbilities!;
        const count = (perm.counters?.[flag.recipientCounter] as number | undefined) ?? 0;
        return count > 0 && flag.recipientTypes.every(t => permTypes.includes(t));
    });
}

/** Any-color-for-abilities — may `pid` spend mana as though any color to activate
 *  `source`'s ability? True when `pid` controls a live permanent carrying
 *  `anyColorForAbilities` whose `sourceTypes` cover `source`'s current types and
 *  `source` is a permanent `pid` controls. (Payment-equivalent: colored pips
 *  become generic — see `spendAsAnyColor` — since any single mana then pays them.) */
export function spendAnyColorForAbility(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    source: MtgCardInstance
): boolean {
    if (findEntity(state, source.id)?.playerId !== pid) return false;
    const srcTypes = currentTypes(state, source);
    return (state.fields.battlefield[pid] || []).some(c => {
        if (c.counters?.abilitiesLost === true) return false;
        const flag = getCardBehavior(getMtgDsl(), c).anyColorForAbilities;
        return flag !== undefined && flag.sourceTypes.some(t => srcTypes.includes(t));
    });
}

/** Rewrite every COLORED pip of a cost to generic — the payment-equivalent of
 *  "spend mana as though it were mana of any color" (a colored pip and a generic
 *  pip are both paid by one mana of any color). X / phyrexian / hybrid pips are
 *  left as-is (already flexible). */
export function spendAsAnyColor(cost: string): string {
    const p = parseCost(cost);
    return serializeCost({ ...p, generic: p.generic + p.colored.length, colored: [] });
}

/**
 * Every mana-ability option a permanent offers RIGHT NOW: its def's
 * producesMana/manaAbilities plus the INTRINSIC abilities of its live basic
 * land types (CR 305.6 — an Urborg-swamped land taps for {B}; Multiversal
 * Passage taps for its chosen type). Intrinsics get keys `basic_w`… so they
 * never collide with def keys. Agatha graft (clause 2): a counters-bearing
 * creature also offers the mana abilities of every creature card exiled with a
 * live Cauldron its controller controls (keys `graft_<donor>_<k>`). One
 * authority for ACTIVATE_MANA_ABILITY, the payment plan, and enumeration.
 */
export function manaOptionsFor(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    perm: MtgCardInstance
): Record<string, MtgManaAbility> {
    if (perm.counters?.abilitiesLost === true) return {}; // Oko's elk taps for nothing
    const behavior = getCardBehavior(getMtgDsl(), perm);
    const options: Record<string, MtgManaAbility> = {};
    if (behavior.producesMana) options['tap'] = { produces: behavior.producesMana };
    for (const [k, mode] of Object.entries(behavior.manaAbilities ?? {})) {
        if (mode.availableIf && !mode.availableIf(state, perm)) continue;
        options[k] = mode;
    }
    // Graft (graftsExiledAbilities): granted mana abilities of the donor cards.
    // Gated on the recipient counter check inside isGraftRecipient (skipped else).
    const controllerId = findEntity(state, perm.id)?.playerId;
    if (controllerId && isGraftRecipient(state, perm, controllerId)) {
        for (const donor of graftDonorTemplates(state, controllerId)) {
            const def = getMtgDsl().cards?.[donor];
            if (!def) continue;
            if (def.producesMana) options[`graft_${donor}_tap`] = { produces: def.producesMana };
            for (const [k, mode] of Object.entries(def.manaAbilities ?? {})) {
                if (mode.availableIf && !mode.availableIf(state, perm)) continue;
                options[`graft_${donor}_${k}`] = mode;
            }
        }
    }
    const printed = new Set((behavior.subtypes ?? []));
    for (const st of currentSubtypes(state, perm)) {
        const color = BASIC_TYPE_COLOR[st];
        if (!color) continue;
        // Printed basic types already carry a def ability; intrinsics cover
        // GRANTED/CHOSEN types only.
        if (printed.has(st) && (behavior.producesMana ?? '').includes(color)) continue;
        if (printed.has(st) && Object.values(behavior.manaAbilities ?? {}).some(m => m.produces === color)) continue;
        options[`basic_${color.toLowerCase()}`] = { produces: color };
    }
    // Grand Abolisher-class activation vetoes apply to MANA abilities too
    // (a mana ability is an activated ability, CR 605.1a) — filtered at THE
    // chokepoint so guard/enumerator/planner/client agree. The hook itself
    // checks the source's zone and effective types, so hand/graveyard
    // activations (channel, cycling, Spirit Guide pitches) and plain lands
    // are untouched (CR 109.2: an "artifact/creature/enchantment" exists
    // only on the battlefield).
    if (controllerId && activateProhibitionError(state, controllerId, perm)) return {};

    // CR 302.6 (batch 11 H): a summoning-sick CREATURE's {T} mana abilities
    // are illegal. Filtered HERE — the ONE chokepoint the guard, the
    // enumerator, the auto-payment planner, and the client's tap affordances
    // all read — because the guard alone already rejected a direct tap while
    // planManaPayment happily tapped a fresh Sylvan Caryatid to pay a cycling
    // cost. Untap-cost (noTap) abilities stay legal; haste lifts it.
    if (isCreatureNow(state, perm) && perm.counters?.summoningSickness === true && !hasKeyword(state, perm, 'haste')) {
        for (const [k, mode] of Object.entries(options)) {
            if (!mode.noTap) delete options[k];
        }
    }
    return options;
}

/** Does `playerId` control a battlefield permanent with any of `subtypes`? */
export function controlsAnySubtype(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    subtypes: string[]
): boolean {
    return (state.fields.battlefield[playerId] || []).some(c =>
        currentSubtypes(state, c).some(st => subtypes.includes(st)));
}

/** An exiled card `pid` may currently play via an impulse permission
 *  (Emberheart Challenger), or undefined. Checked by CAST_SPELL and PLAY_LAND
 *  as a second lookup site after the hand. */
export function impulsePlayableCard(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    cardId: string
): MtgCardInstance | undefined {
    // The PERMISSION (impulsePlayableBy) is the authority, not pile ownership:
    // Ragavan exiles the top of the DAMAGED player's library into THAT player's
    // exile pile, playable by Ragavan's controller (batch 9 J — scanning only
    // the caster's own pile made every cross-pile impulse unplayable).
    const card = state.players
        .flatMap(p => state.fields.exile[p] || [])
        .find(c => c.id === cardId);
    if (!card) return undefined;
    if (card.counters?.impulsePlayableBy !== pid) return undefined;
    // impulseTurn is the LAST turn the permission is valid (single-turn
    // impulses store the current turn; Roku's "until the end of your next
    // turn" stores turnNumber + 2).
    if (((card.counters?.impulseTurn as number | undefined) ?? -1) < state.turnState.turnNumber) return undefined;
    return card;
}

/** Resolve which mana ability a ACTIVATE_MANA_ABILITY invokes: an explicit `abilityKey`
 *  into `manaAbilities`; else the legacy single `producesMana`; else a sole
 *  `manaAbilities` entry. Ambiguity (several abilities, no key) → null. */
/** One entry of `manaAbilities` (or the producesMana shorthand, normalized). */
export type MtgManaAbility = NonNullable<MtgCardDef['manaAbilities']>[string];

export function resolveManaAbility(
    behavior: MtgCardDef,
    abilityKey: string | undefined
): MtgManaAbility | null {
    if (abilityKey) return behavior.manaAbilities?.[abilityKey] ?? null;
    if (behavior.producesMana) return { produces: behavior.producesMana };
    const entries = Object.values(behavior.manaAbilities ?? {});
    return entries.length === 1 ? entries[0]! : null;
}

// ─── Cost algebra & the casting-cost pipeline (CR 601.2f) ────────────────────
// Notation (see MtgCardDef.manaCost): digits = generic, UPPERCASE = colored
// pip, 'X' = X pip, lowercase = PHYREXIAN pip of that color.

export interface ParsedCost {
    generic: number;
    colored: string[];
    /** Number of X pips ('XX' = 2). Scaled by payload.x at announcement. */
    x?: number;
    /** Phyrexian pips, as their UPPERCASE color. Each paid with the color or
     *  2 life (payload.payment.phyrexianLife chooses how many via life). */
    phyrexian?: string[];
    /** Hybrid pips, each as its two options ('WB' = {W/B}) — notation
     *  '(WB)' in cost strings. Payment expands every hybrid assignment and
     *  takes the first payable one (≤2 pips per card in the pool → ≤4
     *  variants). */
    hybrid?: string[];
}

export function parseCost(cost: string): ParsedCost {
    let generic = 0;
    let x = 0;
    const colored: string[] = [];
    const phyrexian: string[] = [];
    const hybrid: string[] = [];
    let digits = '';
    let inHybrid: string | null = null;
    for (const ch of cost) {
        if (inHybrid !== null) {
            if (ch === ')') { hybrid.push(inHybrid); inHybrid = null; } else { inHybrid += ch; }
            continue;
        }
        if (ch === '(') { if (digits) { generic += parseInt(digits, 10); digits = ''; } inHybrid = ''; continue; }
        if (ch >= '0' && ch <= '9') { digits += ch; continue; }
        if (digits) { generic += parseInt(digits, 10); digits = ''; }
        if (ch === 'X') { x++; continue; }
        if (ch >= 'a' && ch <= 'z') { phyrexian.push(ch.toUpperCase()); continue; }
        colored.push(ch);
    }
    if (digits) generic += parseInt(digits, 10);
    return { generic, colored, ...(x > 0 ? { x } : {}), ...(phyrexian.length > 0 ? { phyrexian } : {}), ...(hybrid.length > 0 ? { hybrid } : {}) };
}

/** Every concrete assignment of a cost's hybrid pips ('1(WB)' → ['1W','1B']).
 *  Costs without hybrids return themselves. */
export function expandHybridCosts(cost: string): string[] {
    if (!cost.includes('(')) return [cost];
    const p = parseCost(cost);
    let variants: string[][] = [[]];
    for (const h of p.hybrid ?? []) {
        variants = variants.flatMap(v => [...h].map(opt => [...v, opt]));
    }
    return variants.map(picks => serializeCost({ ...p, hybrid: undefined as never, colored: [...p.colored, ...picks] }));
}

export function serializeCost(c: ParsedCost): string {
    return 'X'.repeat(c.x ?? 0)
        + (c.generic > 0 ? String(c.generic) : '')
        + c.colored.join('')
        + (c.phyrexian ?? []).map(p => p.toLowerCase()).join('')
        + (c.hybrid ?? []).map(h => `(${h})`).join('');
}

/** '1U' + '4' → '5U'. Colored/X/phyrexian/hybrid pips concatenate; generic sums. */
export function addCosts(a: string, b: string): string {
    const pa = parseCost(a), pb = parseCost(b);
    return serializeCost({
        generic: pa.generic + pb.generic,
        colored: [...pa.colored, ...pb.colored],
        x: (pa.x ?? 0) + (pb.x ?? 0),
        phyrexian: [...(pa.phyrexian ?? []), ...(pb.phyrexian ?? [])],
        hybrid: [...(pa.hybrid ?? []), ...(pb.hybrid ?? [])],
    });
}

/** Convoke pays one COLORED pip of `color`: remove an exact colored pip if the
 *  cost has one, else a hybrid pip that includes `color` ({B/G} paid as B).
 *  Mutates `p`; returns whether a pip was consumed. */
export function payConvokePip(p: ParsedCost, color: string): boolean {
    const ci = p.colored.indexOf(color);
    if (ci !== -1) { p.colored.splice(ci, 1); return true; }
    const hi = (p.hybrid ?? []).findIndex(h => h.includes(color));
    if (hi !== -1) { p.hybrid!.splice(hi, 1); return true; }
    return false;
}

/** Cost reduction shaves GENERIC only, floored at {0} — colored pips are never
 *  reduced (Haughty Djinn makes Opt free, but Spell Stutter never costs less
 *  than {U}). */
export function reduceGeneric(cost: string, amount: number): string {
    const p = parseCost(cost);
    return serializeCost({ ...p, generic: Math.max(0, p.generic - amount) });
}

/**
 * Resolve a printed mana string into the CONCRETE mana to pay at this
 * announcement: X pips scale by the announced `x`, phyrexian pips split into
 * life (2 per pip, `phyrexianLife` of them) and their colored halves.
 * Returns the payable mana string + the life owed by the phyrexian choice,
 * or an error string for a malformed announcement.
 */
export function resolveManaCost(
    cost: string,
    announced: { x?: number; phyrexianLife?: number }
): { mana: string; life: number } | string {
    const p = parseCost(cost);
    let generic = p.generic;
    if ((p.x ?? 0) > 0) {
        const x = announced.x;
        if (x === undefined || !Number.isInteger(x) || x < 0) {
            return `This cost has ${p.x} X pip(s) — announce a non-negative integer payload.x.`;
        }
        generic += (p.x ?? 0) * x;
    }
    // (A payload.x with no X pip is tolerated here: "pay X life" additional
    // costs announce x without any X in the mana cost — computeCastCost
    // consumes it. Unknown-x-with-X-pips is still an error above.)
    const phy = p.phyrexian ?? [];
    const viaLife = announced.phyrexianLife ?? 0;
    if (!Number.isInteger(viaLife) || viaLife < 0 || viaLife > phy.length) {
        return `phyrexianLife must be 0..${phy.length} for this cost.`;
    }
    // Life pays the TAIL pips — irrelevant while phyrexian sets are
    // mono-colored (Dismember 'bb'); revisit if a mixed set ever appears.
    const colored = [...p.colored, ...phy.slice(0, phy.length - viaLife)];
    return { mana: serializeCost({ generic, colored, ...(p.hybrid ? { hybrid: p.hybrid } : {}) }), life: viaLife * 2 };
}

/** Sum of every EXTERNAL cost reduction that applies to casting `card` —
 *  the cost-flavored sibling of foldStatModifiers: walks registered
 *  `kind: 'modifier'` effects and asks each behavior's `reduceCost` hook. */
export function foldCostReduction(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    card: MtgCardInstance,
    casterId: string
): number {
    let total = 0;
    for (const eff of state.effects ?? []) {
        if (eff.kind !== 'modifier' || !getMtgDsl().cards?.[eff.sourceTemplateId]) continue;
        const hook = getBehaviorByTemplateId(getMtgDsl(), eff.sourceTemplateId).modifiers?.[eff.key]?.reduceCost;
        if (hook) total += hook(state, card, casterId, eff);
    }
    return total;
}

/**
 * THE casting cost — one pure function used identically by CAST_SPELL's guard
 * and execute (same inputs → same answer, so validation and payment can never
 * diverge), and exported so a client can price a cast live from its
 * playerView. Mirrors CR 601.2f: base + chosen optional costs, then
 * reductions (the card's own `reduceCost`, plus registered external ones),
 * generic-only floor.
 */
export function castingCost(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    card: MtgCardInstance,
    casterId: string,
    options: string[] = []
): string {
    const behavior = getCardBehavior(getMtgDsl(), card);
    let cost = behavior.manaCost ?? '';
    for (const key of options) {
        const opt = behavior.optionalCosts?.options[key];
        if (opt) cost = addCosts(cost, opt.cost);
    }
    const reduction = (behavior.reduceCost?.(state, card, casterId) ?? 0)
        + foldCostReduction(state, card, casterId);
    return reduction > 0 ? reduceGeneric(cost, reduction) : cost;
}

/** The optional-cost keys persisted on a stack object at cast time. */
export function chosenOptions(instance: MtgCardInstance): string[] {
    return ((instance.counters?.options as string | undefined) ?? '').split(',').filter(k => k.length > 0);
}

/** The per-mode target mapping persisted on a stack object at cast time. */
export function chosenOptionTargets(instance: MtgCardInstance): Record<string, string[]> {
    const raw = (instance.counters?.optionTargets as string | undefined) ?? '';
    return raw ? JSON.parse(raw) as Record<string, string[]> : {};
}

/** The repeated-modal selections persisted at cast (the Confluences): the
 *  chosen mode keys in order (repeats allowed). */
export function chosenModes(instance: MtgCardInstance): string[] {
    return ((instance.counters?.modes as string | undefined) ?? '').split(',').filter(k => k.length > 0);
}

/** The index-parallel targets for chosenModes (null for untargeted selections). */
export function chosenModeTargets(instance: MtgCardInstance): (string | null)[] {
    const raw = (instance.counters?.modeTargets as string | undefined) ?? '';
    return raw ? JSON.parse(raw) as (string | null)[] : [];
}

/** The casting method persisted on a stack object at cast time ('default'
 *  when cast for the printed cost). Force of Negation-style "countered this
 *  way" riders and storm-later effects read it. */
export function chosenMethod(instance: MtgCardInstance): string {
    return (instance.counters?.method as string | undefined) ?? 'default';
}

/** A card's colors: explicit `colors` def data, else derived from its mana
 *  cost's colored + phyrexian pips (CR 202.2). Lands/artifacts with no pips
 *  are colorless ([]). */
export function cardColors(behavior: MtgCardDef): string[] {
    if (behavior.colors) return behavior.colors;
    const p = parseCost(behavior.manaCost ?? '');
    return [...new Set([...p.colored, ...(p.phyrexian ?? []), ...(p.hybrid ?? []).flatMap(h => [...h])])].filter(c => 'WUBRG'.includes(c));
}

/** The presentation shell a face-down permanent shows publicly: a nameless
 *  2/2 colorless creature (CR 708.2). Its GAMEPLAY characteristics come from
 *  the faceDown short-circuits above; this template only backs the client-facing
 *  snapshot the `presentationLayers` hook ships. */
export const FACE_DOWN_CREATURE_ID = 'face_down_creature';

/** An INSTANCE's live colors: a face-down permanent is colorless (CR 708.2);
 *  otherwise its real card's colors. The instance-aware counterpart of
 *  `cardColors` (which takes only a def and can't see the faceDown flag). */
export function instanceColors(instance: MtgCardInstance): string[] {
    if (instance.counters?.faceDown === true) return [];
    return cardColors(getCardBehavior(getMtgDsl(), instance));
}

/** An INSTANCE's live name for GAMEPLAY: empty while face down (a face-down
 *  permanent has no name — so it never groups under the legend rule), otherwise
 *  its real printed name. */
export function instanceName(instance: MtgCardInstance): string {
    if (instance.counters?.faceDown === true) return '';
    return getCardBehavior(getMtgDsl(), instance).name;
}

/**
 * MANIFEST a card FACE DOWN as a 2/2 (CR 701.34 / 708): move it onto its
 * controller's battlefield and stamp `faceDown`. A face-down permanent has NO
 * abilities, so — unlike enterBattlefield — this registers NOTHING and fires no
 * ETB; the faceDown short-circuits in the characteristic fns make it a vanilla
 * 2/2 colorless creature, and the engine's `presentationLayers` hook ships a
 * public shell whose real identity rides only to the controller. Turning it
 * face up (TURN_FACE_UP) clears the flag and registers the real abilities.
 */
export function manifestFaceDown(
    cardId: string,
    controllerId: string
): GameAction[] {
    return [
        moveEntity({ entityId: cardId, toField: 'battlefield', toPlayerId: controllerId }),
        ...enterBattlefieldReset(cardId),
        modifyEntityCounter({ entityId: cardId, counterKey: 'faceDown', operation: 'set', value: true }),
    ];
}

/**
 * MANIFEST DREAD (CR 701.56): look at the top two cards of `controllerId`'s
 * library; they choose one to put onto the battlefield face down as a 2/2 and
 * the other into their graveyard. Posts the shared choice `choiceId` (authored
 * inline on the source card) with the two CANDIDATE IDS captured now — so the
 * later choice resolution is order-independent (it manifests those exact cards,
 * not "whatever is on top then"). Totality-safe:
 *  - 2+ cards → a two-option choice (always satisfiable);
 *  - exactly 1 → that card is manifested, no choice (no "other" to bin);
 *  - 0 → nothing happens.
 *
 * `offset` is the ordinal simultaneity guard (spec §4.1a): when SEVERAL manifest
 * triggers resolve off ONE upkeep event they read one snapshot, so each must
 * claim a DISTINCT window of the library — the Nth firing looks at cards
 * `[2N, 2N+2)`, mirroring the sequential stack resolution (each real resolution
 * would look at the new top after the previous manifested two). A lone manifest
 * (offset 0) reads the true top two.
 */
export function manifestDread(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    controllerId: string,
    choiceId: string,
    uniq: string | number,
    offset = 0
): GameAction[] {
    const top = (state.fields.deck[controllerId] || []).slice(offset, offset + 2);
    if (top.length === 0) return [];
    if (top.length === 1) return manifestFaceDown(top[0]!.id, controllerId);
    return [
        revealEntity({ entityIds: top.map(c => c.id), toPlayers: [controllerId] }),
        ...postChoice(state, choiceId, controllerId, { topA: top[0]!.id, topB: top[1]!.id }, uniq),
    ];
}

// ─── Payment kinds — the non-mana cost registry ──────────────────────────────
//
// One behavior per key of MtgCostComponents, dispatched generically by
// CAST_SPELL / ACTIVATE_ABILITY: `validate` gates the caster's concrete
// choices (payload.payment) BEFORE anything is paid; `pay` emits the payment
// actions, which the executes run FIRST, before mana (the GA Floating-Memory
// ordering). A new resource kind is one entry here — never a conditional in
// an action executor. (Registry-not-card-hosted for the same reason as
// MTG_REPLACEMENTS: many cards share one kind.)

export interface PaymentKindBehavior {
    validate: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        casterId: string,
        params: unknown,
        chosen: unknown,
        ctx: { castingCardId?: string }
    ) => true | string;
    pay: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        casterId: string,
        params: unknown,
        chosen: unknown
    ) => GameAction[];
}

// Shared sub-checks for the id-list payment kinds: a chosen id resolved
// against one of the caster's zones (undefined if absent), and the array-shape
// guard every id-list component runs before its per-kind checks. Extracted so
// the registry validators/pays name the check instead of re-spelling the zone
// indexing and the string[] test in each entry.
const controlledPermanent = (
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    casterId: string,
    id: string,
): MtgCardInstance | undefined => (state.fields.battlefield[casterId] || []).find(c => c.id === id);

const handCard = (
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    casterId: string,
    id: string,
): MtgCardInstance | undefined => (state.fields.hand[casterId] || []).find(c => c.id === id);

const graveyardCard = (
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    casterId: string,
    id: string,
): MtgCardInstance | undefined => (state.fields.graveyard[casterId] || []).find(c => c.id === id);

/** True iff `chosen` is an array of strings — the shape every id-list payment
 *  component requires before its per-kind checks run. Equivalent to the
 *  `!Array.isArray(chosen) || chosen.some(c => typeof c !== 'string')` guard. */
const isStringIds = (chosen: unknown): chosen is string[] =>
    Array.isArray(chosen) && !chosen.some(c => typeof c !== 'string');

/** Chosen battlefield permanents for a filtered component (sacrifice /
 *  returnToHand): distinct, controlled by the caster, matching the filter. */
function validateChosenPermanents(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    casterId: string,
    params: { subtype?: string; type?: string; count: number },
    chosen: unknown,
    verb: string
): true | string {
    if (!isStringIds(chosen)) {
        return `payment.${verb} must be string[] (permanent ids).`;
    }
    if (chosen.length !== params.count || new Set(chosen).size !== chosen.length) {
        return `${verb}: requires exactly ${params.count} distinct permanent(s).`;
    }
    for (const id of chosen) {
        // "Sacrifice ANOTHER ~" — the source (injected as params.sourceId at the
        // activation boundary) cannot pay for itself.
        if ((params as { other?: boolean }).other && (params as { sourceId?: string }).sourceId === id) {
            return `${verb}: must be another permanent (not the source).`;
        }
        const perm = controlledPermanent(state, casterId, id);
        if (!perm) return `${verb}: '${id}' is not a permanent you control.`;
        const behavior = getCardBehavior(getMtgDsl(), perm);
        if ((params as { nontoken?: boolean }).nontoken && perm.isToken === true) {
            return `${verb}: '${perm.name}' is a token.`;
        }
        if ((params as { nonland?: boolean }).nonland && behavior.types.includes('land')) {
            return `${verb}: '${perm.name}' is a land (nonland required).`;
        }
        if (params.subtype && !(behavior.subtypes ?? []).includes(params.subtype)) {
            return `${verb}: '${perm.name}' is not a ${params.subtype}.`;
        }
        if (params.type && !behavior.types.includes(params.type)) {
            return `${verb}: '${perm.name}' is not a ${params.type}.`;
        }
        const anyOf = (params as { typeAnyOf?: string[] }).typeAnyOf;
        if (anyOf && !anyOf.some(ty => behavior.types.includes(ty))) {
            return `${verb}: '${perm.name}' is not a ${anyOf.join(' or ')}.`;
        }
        const colors = (params as { colors?: string[] }).colors;
        if (colors && !cardColors(behavior).some(c => colors.includes(c))) {
            return `${verb}: '${perm.name}' is not ${colors.join('/')}.`;
        }
    }
    return true;
}

export const MTG_PAYMENT_KINDS: Record<string, PaymentKindBehavior> = {
    // Pay N life — legal only with N or more life (CR 119.4); plain life
    // loss, not damage.
    life: {
        validate: (state, casterId, params) => {
            const n = params as number;
            return (state.counters.health[casterId] ?? 0) >= n
                ? true : `Cannot pay ${n} life with ${state.counters.health[casterId] ?? 0}.`;
        },
        pay: (_state, casterId, params) => [
            modifyCounter({ counterId: 'health', playerId: casterId, operation: 'add', value: -(params as number) }),
        ],
    },
    // Exile matching cards from hand (pitch costs). The card being cast can
    // never pitch itself — it is already leaving the hand for the stack.
    exileFromHand: {
        validate: (state, casterId, params, chosen, ctx) => {
            const p = params as { colors?: string[]; count: number };
            if (!isStringIds(chosen)) {
                return 'payment.exileFromHand must be string[] (card ids).';
            }
            if (chosen.length !== p.count || new Set(chosen).size !== chosen.length) {
                return `exileFromHand: requires exactly ${p.count} distinct card(s).`;
            }
            for (const id of chosen) {
                if (id === ctx.castingCardId) return 'A spell cannot pay its own pitch cost.';
                const card = handCard(state, casterId, id);
                if (!card) return `exileFromHand: '${id}' is not in your hand.`;
                if (p.colors && !cardColors(getCardBehavior(getMtgDsl(), card)).some(c => p.colors!.includes(c))) {
                    return `exileFromHand: '${card.name}' is not ${p.colors.join('/')}.`;
                }
            }
            return true;
        },
        pay: (state, casterId, _params, chosen) => (chosen as string[]).map(id => {
            const card = handCard(state, casterId, id)!;
            return moveEntity({ entityId: id, toField: 'exile', toPlayerId: (card.owner as string | undefined) ?? casterId });
        }),
    },
    // Remove counters from the ABILITY'S OWN SOURCE ("Remove a charge
    // counter from ~:" — Umezawa's Jitte). params: {counterKey, count};
    // chosen is unused (no choice to make).
    removeSourceCounter: {
        validate: (state, _casterId, params, _chosen, ctx) => {
            const p = params as { counterKey: string; count: number; sourceId?: string };
            const sourceId = p.sourceId ?? ctx.castingCardId;
            if (!sourceId) return 'removeSourceCounter: no source.';
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, sourceId);
            const have = ((loc?.entity as MtgCardInstance | undefined)?.counters?.[p.counterKey] as number | undefined) ?? 0;
            return have >= p.count ? true : `Not enough ${p.counterKey} counters (${have}/${p.count}).`;
        },
        pay: (_state, _casterId, params) => {
            const p = params as { counterKey: string; count: number; sourceId?: string };
            return p.sourceId
                ? [modifyEntityCounter({ entityId: p.sourceId, counterKey: p.counterKey, operation: 'add', value: -p.count })]
                : [];
        },
    },
    // Crew: tap any number of your untapped creatures with enough total
    // power (Vehicles; a Pilot's crewBonus counts extra). Chosen ids ride
    // payload.payment.tapCreatures.
    tapCreatures: {
        validate: (state, casterId, params, chosen) => {
            const p = params as { totalPower: number; sourceId?: string };
            if (!isStringIds(chosen) || chosen.length === 0) {
                return 'payment.tapCreatures must be a non-empty string[] (creature ids).';
            }
            if (new Set(chosen).size !== chosen.length) return 'tapCreatures: duplicate ids.';
            let total = 0;
            for (const id of chosen) {
                // "Tap any number of OTHER creatures…" (Saddle) — the source is
                // injected at the ACTIVATE boundary and excluded here. (Crew
                // taps a Vehicle, never a creature, so this never bites it.)
                if (p.sourceId !== undefined && id === p.sourceId) return `tapCreatures: '${id}' is the Mount itself (tap OTHER creatures).`;
                const perm = controlledPermanent(state, casterId, id);
                if (!perm) return `tapCreatures: '${id}' is not a permanent you control.`;
                if (!isCreatureNow(state, perm)) return `tapCreatures: '${perm.name}' is not a creature.`;
                if (perm.counters?.tapped) return `tapCreatures: '${perm.name}' is already tapped.`;
                total += calculatePower(state, perm)
                    + ((getCardBehavior(getMtgDsl(), perm).crewBonus as number | undefined) ?? 0);
            }
            return total >= p.totalPower ? true : `tapCreatures: total power ${total} is less than crew ${p.totalPower}.`;
        },
        pay: (_state, _casterId, _params, chosen) => (chosen as string[]).map(id =>
            modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true })),
    },
    // Convoke (CR 702.51): tap the creatures whose { id, pays } assignments
    // computeCastCost already validated against the cost (colored pips + generic).
    // params.ids is the authoritative id list; the light re-validation guards
    // the tap legality. Pays by tapping the ids.
    convoke: {
        validate: (state, casterId, _params, chosen) => {
            if (!Array.isArray(chosen)) return 'payment.convoke must be an array of { id, pays }.';
            for (const e of chosen) {
                const id = (e as { id?: unknown })?.id;
                if (typeof id !== 'string') return 'convoke: each entry needs a string id.';
                const perm = controlledPermanent(state, casterId, id);
                if (!perm) return `convoke: '${id}' is not a permanent you control.`;
                if (!isCreatureNow(state, perm)) return `convoke: '${perm.name}' is not a creature.`;
                if (perm.counters?.tapped) return `convoke: '${perm.name}' is already tapped.`;
            }
            return true;
        },
        pay: (_state, _casterId, params, _chosen) => ((params as { ids: string[] }).ids).map(id =>
            modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true })),
    },
    // Tap N untapped permanents you control matching a subtype (Otharri's "Tap
    // an untapped Rebel you control") — distinct from crew (which taps for total
    // power). Pays by tapping the chosen ids.
    tapPermanents: {
        validate: (state, casterId, params, chosen) => {
            const p = params as { subtype?: string; types?: string[]; count: number };
            if (!isStringIds(chosen)
                || chosen.length !== p.count || new Set(chosen).size !== chosen.length) {
                return `tapPermanents: requires exactly ${p.count} distinct permanent id(s).`;
            }
            for (const id of chosen) {
                const perm = controlledPermanent(state, casterId, id);
                if (!perm) return `tapPermanents: '${id}' is not a permanent you control.`;
                if (perm.counters?.tapped) return `tapPermanents: '${perm.name}' is already tapped.`;
                if (p.subtype && !currentSubtypes(state, perm).includes(p.subtype)) {
                    return `tapPermanents: '${perm.name}' is not a ${p.subtype}.`;
                }
                // Type-family filter ("three untapped artifacts and/or
                // creatures" — Warden of the Inner Sky): EFFECTIVE types.
                if (p.types && !p.types.some(t => currentTypes(state, perm).includes(t))) {
                    return `tapPermanents: '${perm.name}' is not a ${p.types.join(' or ')}.`;
                }
            }
            return true;
        },
        pay: (_state, _casterId, _params, chosen) => (chosen as string[]).map(id =>
            modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true })),
    },
    // "Remove N +1/+1 counters from among creatures you control" (Hopeful
    // Initiate). Payment is a creature-id list of length N — REPEATS legal
    // (two counters off one creature); each id must hold enough counters for
    // its occurrences. The enumerator's greedy picker proposes distinct-id
    // forms; the guard accepts client-composed repeats.
    removePlus1Among: {
        validate: (state, casterId, params, chosen) => {
            const p = params as { count: number };
            if (!isStringIds(chosen) || chosen.length !== p.count) {
                return `removePlus1Among: requires exactly ${p.count} creature id(s) (repeats allowed).`;
            }
            const uses = new Map<string, number>();
            for (const id of chosen) uses.set(id, (uses.get(id) ?? 0) + 1);
            for (const [id, n] of uses) {
                const perm = controlledPermanent(state, casterId, id);
                if (!perm) return `removePlus1Among: '${id}' is not a permanent you control.`;
                if (!isCreatureNow(state, perm)) return `removePlus1Among: '${perm.name}' is not a creature.`;
                if (((perm.counters?.plus1 as number | undefined) ?? 0) < n) {
                    return `removePlus1Among: '${perm.name}' does not have ${n} +1/+1 counter(s).`;
                }
            }
            return true;
        },
        pay: (_state, _casterId, _params, chosen) => {
            const uses = new Map<string, number>();
            for (const id of chosen as string[]) uses.set(id, (uses.get(id) ?? 0) + 1);
            return [...uses].map(([id, n]) =>
                modifyEntityCounter({ entityId: id, counterKey: 'plus1', operation: 'add', value: -n }));
        },
    },
    // Sacrifice matching controlled permanents. A sacrificed CREATURE dies —
    // routed through CREATURE_DIED so dies-triggers and death replacements
    // see it; non-creatures just move.
    sacrifice: {
        validate: (state, casterId, params, chosen) =>
            validateChosenPermanents(state, casterId, params as { subtype?: string; type?: string; count: number }, chosen, 'sacrifice'),
        pay: (state, casterId, _params, chosen) => (chosen as string[]).map(id => {
            const perm = controlledPermanent(state, casterId, id)!;
            const behavior = getCardBehavior(getMtgDsl(), perm);
            if (behavior.types.includes('creature')) {
                return { type: 'CREATURE_DIED', payload: { entityId: id, toZone: 'graveyard', controllerId: casterId, permanentType: 'creature' } } as GameAction;
            }
            return moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: (perm.owner as string | undefined) ?? casterId });
        }),
    },
    // Discard matching cards from hand (Bitter Triumph's additional cost) —
    // routed through the semantic DISCARD_CARD event so discard-triggers see it.
    discard: {
        validate: (state, casterId, params, chosen, ctx) => {
            const p = params as { count: number };
            if (!isStringIds(chosen)) {
                return 'payment.discard must be string[] (card ids).';
            }
            if (chosen.length !== p.count || new Set(chosen).size !== chosen.length) {
                return `discard: requires exactly ${p.count} distinct card(s).`;
            }
            for (const id of chosen) {
                if (id === ctx.castingCardId) return 'A spell cannot pay its cost by discarding itself.';
                const card = handCard(state, casterId, id);
                if (!card) return `discard: '${id}' is not in your hand.`;
                const typeFilter = (params as { type?: string }).type;
                if (typeFilter && !getCardBehavior(getMtgDsl(), card).types.includes(typeFilter)) {
                    return `discard: '${card.name}' is not a ${typeFilter} card.`;
                }
            }
            return true;
        },
        pay: (_state, casterId, _params, chosen) => (chosen as string[]).map(id => (
            { type: 'DISCARD_CARD', payload: { playerId: casterId, cardId: id } } as GameAction
        )),
    },
    // Exile OTHER cards from your own graveyard (escape's cost, Breach's
    // blanket escape, delve's per-card generic payment).
    exileFromGraveyard: {
        validate: (state, casterId, params, chosen, ctx) => {
            const p = params as { count: number; min?: boolean; minTypes?: number };
            if (!isStringIds(chosen)) {
                return 'payment.exileFromGraveyard must be string[] (card ids).';
            }
            if (new Set(chosen).size !== chosen.length
                || (p.min ? chosen.length < p.count : chosen.length !== p.count)) {
                return `exileFromGraveyard: requires ${p.min ? 'at least' : 'exactly'} ${p.count} distinct card(s).`;
            }
            for (const id of chosen) {
                if (id === ctx.castingCardId) return 'A spell cannot exile itself to pay its own cost.';
                if (!graveyardCard(state, casterId, id)) {
                    return `exileFromGraveyard: '${id}' is not in your graveyard.`;
                }
            }
            if (p.minTypes !== undefined) {
                // Nethergoyf's escape: "with four or more card types among them".
                const types = new Set(chosen.flatMap(id =>
                    getCardBehavior(getMtgDsl(), graveyardCard(state, casterId, id)!).types));
                if (types.size < p.minTypes) {
                    return `exileFromGraveyard: the exiled cards must span at least ${p.minTypes} card types (chosen span ${types.size}).`;
                }
            }
            return true;
        },
        pay: (state, casterId, _params, chosen) => (chosen as string[]).map(id => {
            const card = graveyardCard(state, casterId, id)!;
            return moveEntity({ entityId: id, toField: 'exile', toPlayerId: (card.owner as string | undefined) ?? casterId });
        }),
    },
    // Collect evidence N (CR 701.61): exile cards from your graveyard whose
    // total mana value is `value` or greater. No count — the constraint is on
    // the summed mana value; over-exiling is legal (the player's choice). The
    // casting card can't exile itself (it isn't in the graveyard yet anyway).
    collectEvidence: {
        validate: (state, casterId, params, chosen, ctx) => {
            const p = params as { value: number };
            if (!isStringIds(chosen)) {
                return 'payment.collectEvidence must be string[] (card ids).';
            }
            if (new Set(chosen).size !== chosen.length) return 'collectEvidence: duplicate card ids.';
            let total = 0;
            for (const id of chosen) {
                if (id === ctx.castingCardId) return 'A spell cannot exile itself to collect evidence.';
                const card = graveyardCard(state, casterId, id);
                if (!card) return `collectEvidence: '${id}' is not in your graveyard.`;
                total += manaValue(getCardBehavior(getMtgDsl(), card));
            }
            return total >= p.value
                ? true : `collectEvidence: exiled cards total mana value ${total}, need ${p.value}.`;
        },
        pay: (state, casterId, _params, chosen) => (chosen as string[]).map(id => {
            const card = graveyardCard(state, casterId, id)!;
            return moveEntity({ entityId: id, toField: 'exile', toPlayerId: (card.owner as string | undefined) ?? casterId });
        }),
    },
    // Improvise (CR 702.126): tap untapped artifacts you control; each pays
    // for {1}. Mirrors delve's per-card generic discount (computeCastCost
    // adds the component and the reduction together).
    tapArtifacts: {
        validate: (state, casterId, params, chosen, _ctx) => {
            const p = params as { count: number };
            if (!isStringIds(chosen)) {
                return 'payment.tapArtifacts must be string[] (artifact ids).';
            }
            if (chosen.length !== p.count || new Set(chosen).size !== chosen.length) {
                return `tapArtifacts: requires exactly ${p.count} distinct artifact(s).`;
            }
            for (const id of chosen) {
                const perm = controlledPermanent(state, casterId, id);
                if (!perm) return `tapArtifacts: '${id}' is not a permanent you control.`;
                if (!currentTypes(state, perm).includes('artifact')) return `tapArtifacts: '${perm.name}' is not an artifact.`;
                if (perm.counters?.tapped) return `tapArtifacts: '${perm.name}' is already tapped.`;
            }
            return true;
        },
        pay: (_state, _casterId, _params, chosen) => (chosen as string[]).map(id =>
            modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true })),
    },
    // Return matching controlled permanents to their OWNERS' hands (CR 108.3).
    returnToHand: {
        validate: (state, casterId, params, chosen) =>
            validateChosenPermanents(state, casterId, params as { subtype?: string; count: number }, chosen, 'returnToHand'),
        pay: (state, casterId, _params, chosen) => (chosen as string[]).map(id => {
            const perm = controlledPermanent(state, casterId, id)!;
            return moveEntity({ entityId: id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? casterId });
        }),
    },
};

/** A fully-resolved announcement cost: the concrete mana string plus every
 *  non-mana component (life folded in as a `life` component). */
export interface CastCostQuote {
    method: string;
    mana: string;
    components: { kind: string; params: unknown }[];
}

/**
 * THE announcement-cost authority (CR 601.2f, extended for casting METHODS):
 * base cost of the chosen method (printed, or an alternateCosts entry —
 * availability checked here) + chosen optional costs + X/phyrexian
 * resolution + reductions (mana component only, generic floor {0}).
 * Returns an error string for an illegal/malformed announcement. Used
 * IDENTICALLY by CAST_SPELL's guard and execute — and exported as the
 * client's price-preview API alongside `castingCost`.
 */
export function computeCastCost(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    card: MtgCardInstance,
    casterId: string,
    payload: {
        method?: string | undefined;
        options?: string[] | undefined;
        x?: number | undefined;
        payment?: { phyrexianLife?: number | undefined; exileFromGraveyard?: string[] | undefined } | undefined;
    }
): CastCostQuote | string {
    const behavior = getCardBehavior(getMtgDsl(), card);
    const method = payload.method ?? 'default';
    const components: { kind: string; params: unknown }[] = [];
    let mana: string;

    if (method === 'default') {
        if (behavior.requiresMethod) {
            return `'${card.name}' requires choosing a cost: ${Object.keys(behavior.alternateCosts ?? {}).join(' / ')} (payload.method).`;
        }
        mana = behavior.manaCost ?? '';
    } else if (method === 'granted') {
        // A grant stamped onto the instance (Snapcaster's flashback, Dauthi's
        // free play): the mana cost rides the card's counters.
        const granted = card.counters?.grantedCastCost as string | undefined;
        if (granted === undefined) return `'${card.name}' has no granted casting cost.`;
        mana = granted;
    } else if (method === 'lier_flashback') {
        // Lier's blanket flashback: the card's own printed mana cost.
        mana = behavior.manaCost ?? '';
    } else if (method === 'omniscience') {
        // "You MAY cast spells from your hand without paying their mana
        // costs" — an OPTIONAL method (the normal-cost cast stays offered):
        // legal only from the caster's own hand while they control a
        // freeHandCasts permanent. Zeroes the mana half; additional/optional
        // components and tax statics below still apply (CR 601.2f).
        if (!(state.fields.hand[casterId] || []).some(c => c.id === card.id)) {
            return `'${card.name}' can only be cast via Omniscience from your hand.`;
        }
        if (!(state.fields.battlefield[casterId] || []).some(c =>
            c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).freeHandCasts === true)) {
            return `You control no permanent allowing free casts from hand.`;
        }
        mana = '';
    } else if (method === 'breach') {
        // Underworld Breach's blanket escape: own mana cost + exile three
        // other cards from your graveyard. Zone legality is the guard's check.
        mana = behavior.manaCost ?? '';
        components.push({ kind: 'exileFromGraveyard', params: { count: 3 } });
    } else if (method === 'retrace') {
        // Wrenn and Six's emblem (CR 702.107): own mana cost + discard a land.
        // The permission-row check is locateCastableCard's; this is the price.
        mana = behavior.manaCost ?? '';
        components.push({ kind: 'discard', params: { count: 1, type: 'land' } });
    } else if (libraryTopCostMode(state, casterId, method) === 'life') {
        // castFromLibraryTop (Bolas's Citadel, 'citadel'): from the top of the
        // library, life equal to mana value RATHER THAN the mana cost. Zone
        // legality is the locate's.
        mana = '';
        components.push({ kind: 'life', params: manaValue(behavior) });
    } else if (controlsGraveyardRecastMethod(state, casterId, method)) {
        // graveyardRecast (Lurrus 'dreamden' MV≤2, Serra 'paragon' MV≤3): the
        // once-per-turn graveyard recast pays the NORMAL cost; the latch and
        // zone/MV legality are locateCastableCard's business.
        mana = behavior.manaCost ?? '';
    } else {
        const alt = behavior.alternateCosts?.[method];
        if (!alt) return `'${card.name}' has no casting method '${method}'.`;
        const avail = alt.available?.(state, card, casterId) ?? true;
        if (avail !== true) return avail;
        mana = alt.cost.mana ?? '';
        for (const [kind, params] of Object.entries(alt.cost)) {
            if (kind !== 'mana' && kind !== 'life' && params !== undefined) components.push({ kind, params });
        }
        if (alt.cost.life) components.push({ kind: 'life', params: alt.cost.life });
    }

    // A stamped cost penalty (Elite Spellbinder's exile tax) adds generic.
    const penalty = card.counters?.costPenalty as number | undefined;
    if (penalty !== undefined && penalty > 0) {
        mana = addCosts(mana, String(penalty));
    }

    // Standing tax statics (Thalia: "Noncreature spells cost {1} more to
    // cast") — presence-scan over EVERY battlefield (symmetric, incl. the
    // controller's own spells), abilitiesLost-gated, summed across copies.
    if (!behavior.types.includes('creature')) {
        let tax = 0;
        for (const pp of state.players) {
            for (const perm of state.fields.battlefield[pp] || []) {
                if (perm.counters?.abilitiesLost === true) continue;
                tax += getCardBehavior(getMtgDsl(), perm).taxNoncreatureSpells ?? 0;
            }
        }
        if (tax > 0) mana = addCosts(mana, String(tax));
    }

    // Multikicker / replicate: the per-instance cost paid payload.x times.
    if (behavior.multikicker !== undefined && (payload.x ?? 0) > 0) {
        for (let i = 0; i < payload.x!; i++) mana = addCosts(mana, behavior.multikicker);
    }

    // Additional costs apply whatever the method (CR 601.2f gathers them all).
    for (const key of payload.options ?? []) {
        const opt = behavior.optionalCosts?.options[key];
        if (opt) mana = addCosts(mana, opt.cost);
    }
    // Escalate (CR 702.72): the escalate cost is paid once per mode BEYOND the
    // first (modes are the chosen optionalCosts.options). One merged component
    // per kind, scaled by the extra-mode count.
    if (behavior.escalate) {
        const extra = Math.max(0, (payload.options?.length ?? 0) - 1);
        if (extra > 0) {
            if (behavior.escalate.mana) for (let i = 0; i < extra; i++) mana = addCosts(mana, behavior.escalate.mana);
            if (behavior.escalate.discard) {
                components.push({ kind: 'discard', params: { count: behavior.escalate.discard.count * extra, ...(behavior.escalate.discard.type ? { type: behavior.escalate.discard.type } : {}) } });
            }
            if (behavior.escalate.life) components.push({ kind: 'life', params: behavior.escalate.life * extra });
        }
    }
    if (behavior.additionalCost) {
        const { life: lifeSpec, ...rest } = behavior.additionalCost;
        for (const [kind, params] of Object.entries(rest)) {
            if (params !== undefined) components.push({ kind, params });
        }
        if (lifeSpec !== undefined) {
            let owed: number;
            if (lifeSpec === 'X') {
                // "Pay X life" (Toxic Deluge): X is announced, not a mana pip.
                if (payload.x === undefined || !Number.isInteger(payload.x) || payload.x < 0) {
                    return `'${card.name}' has a "pay X life" cost — announce a non-negative integer payload.x.`;
                }
                owed = payload.x;
            } else {
                owed = lifeSpec;
            }
            if (owed > 0) components.push({ kind: 'life', params: owed });
        }
    }

    const resolved = resolveManaCost(mana, { ...(payload.x !== undefined ? { x: payload.x } : {}), ...(payload.payment?.phyrexianLife !== undefined ? { phyrexianLife: payload.payment.phyrexianLife } : {}) });
    if (typeof resolved === 'string') return resolved;
    if (resolved.life > 0) {
        const existing = components.find(c => c.kind === 'life');
        if (existing) existing.params = (existing.params as number) + resolved.life;
        else components.push({ kind: 'life', params: resolved.life });
    }

    // Delve: each exiled graveyard card pays for {1} (never below the
    // remaining generic — over-exiling would burn cards for nothing).
    let delveCut = 0;
    const delveIds = (payload.payment as { exileFromGraveyard?: string[] } | undefined)?.exileFromGraveyard;
    if (behavior.delve && Array.isArray(delveIds) && delveIds.length > 0) {
        const generic = parseCost(resolved.mana).generic;
        if (delveIds.length > generic) {
            return `Delve: cannot exile more cards (${delveIds.length}) than the generic cost ({${generic}}).`;
        }
        delveCut = delveIds.length;
        components.push({ kind: 'exileFromGraveyard', params: { count: delveCut } });
    }

    // Improvise: each tapped artifact pays for {1} (delve's twin).
    let improviseCut = 0;
    const improviseIds = (payload.payment as { tapArtifacts?: string[] } | undefined)?.tapArtifacts;
    if (behavior.improvise && Array.isArray(improviseIds) && improviseIds.length > 0) {
        const generic = parseCost(resolved.mana).generic - delveCut;
        if (improviseIds.length > generic) {
            return `Improvise: cannot tap more artifacts (${improviseIds.length}) than the generic cost ({${generic}}).`;
        }
        improviseCut = improviseIds.length;
        components.push({ kind: 'tapArtifacts', params: { count: improviseCut } });
    }

    // Convoke: each tapped creature pays {1} OR one pip of its own color. Unlike
    // delve/improvise (generic-only) it can also consume COLORED / hybrid pips.
    let convokeGenericCut = 0;
    const convokeList = (payload.payment as { convoke?: Array<{ id: string; pays: string }> } | undefined)?.convoke;
    if (behavior.convoke && Array.isArray(convokeList) && convokeList.length > 0) {
        const p = parseCost(resolved.mana); // colored pips removed in-place below
        const ids: string[] = [];
        const seen = new Set<string>();
        for (const entry of convokeList) {
            const id = entry?.id;
            const pays = entry?.pays;
            if (typeof id !== 'string') return 'Convoke: each entry needs a creature id.';
            if (seen.has(id)) return `Convoke: '${id}' tapped twice.`;
            seen.add(id);
            const perm = (state.fields.battlefield[casterId] || []).find(c => c.id === id);
            if (!perm) return `Convoke: '${id}' is not a permanent you control.`;
            if (!isCreatureNow(state, perm)) return `Convoke: '${perm.name}' is not a creature.`;
            if (perm.counters?.tapped) return `Convoke: '${perm.name}' is already tapped.`;
            if (pays === '1') {
                convokeGenericCut += 1;
            } else if (typeof pays === 'string' && pays.length === 1 && 'WUBRG'.includes(pays)) {
                if (!cardColors(getCardBehavior(getMtgDsl(), perm)).includes(pays)) {
                    return `Convoke: '${perm.name}' is not ${pays} and can't pay {${pays}}.`;
                }
                if (!payConvokePip(p, pays)) return `Convoke: no {${pays}} pip left to pay.`;
            } else {
                return `Convoke: '${id}' pays must be '1' or a single color it is.`;
            }
            ids.push(id);
        }
        if (convokeGenericCut > p.generic - delveCut - improviseCut) {
            return `Convoke: paid {1} more times (${convokeGenericCut}) than the remaining generic ({${p.generic - delveCut - improviseCut}}).`;
        }
        resolved.mana = serializeCost(p); // colored/hybrid pips convoke paid are gone
        components.push({ kind: 'convoke', params: { ids } });
    }

    // Emerge (CR 702.97): the emerge alt-cost's generic is reduced by the
    // sacrificed artifact's mana value. The `sacrifice` cost component (added
    // from the alternateCosts entry above) performs the actual sacrifice; this
    // reads the SAME chosen permanent (payload.payment.sacrifice[0], still on
    // the battlefield when both guard and execute recompute this quote) and
    // discounts the generic by its mana value. Gated to the emerge method so
    // every other cast is untouched (golden-neutral).
    let emergeCut = 0;
    if (method === 'emerge') {
        const sacIds = (payload.payment as { sacrifice?: string[] } | undefined)?.sacrifice;
        const sacId = Array.isArray(sacIds) ? sacIds[0] : undefined;
        if (typeof sacId === 'string') {
            const sacPerm = (state.fields.battlefield[casterId] || []).find(c => c.id === sacId);
            if (sacPerm) emergeCut = manaValue(getCardBehavior(getMtgDsl(), sacPerm));
        }
    }

    const reduction = (behavior.reduceCost?.(state, card, casterId) ?? 0)
        + foldCostReduction(state, card, casterId) + delveCut + improviseCut + convokeGenericCut + emergeCut;
    return {
        method,
        mana: reduction > 0 ? reduceGeneric(resolved.mana, reduction) : resolved.mana,
        components,
    };
}

// ─── Destruction & life ──────────────────────────────────────────────────────

/** Destroy a permanent (CR 701.7): creatures/planeswalkers die through
 *  CREATURE_DIED (dies-triggers + death replacements apply); other
 *  permanents move to their owner's graveyard. No-op if `id` already left
 *  the battlefield. */
export function destroyPermanent(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    id: string
): GameAction[] {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
    if (!loc || loc.fieldName !== 'battlefield') return [];
    const perm = loc.entity as MtgCardInstance;
    const behavior = getCardBehavior(getMtgDsl(), perm);
    // CR 702.12: "destroy" does nothing to an indestructible permanent.
    if (hasKeyword(state, perm, 'indestructible')) return [];
    if (behavior.types.includes('creature') || behavior.types.includes('planeswalker')) {
        return [{ type: 'CREATURE_DIED', payload: { entityId: id, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: behavior.types.includes('creature') ? 'creature' : 'planeswalker' } }];
    }
    return [moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
}

/** Gain life — THE life-gain path: consults the "can't gain life" flag
 *  (Screaming Nemesis), which was dormant until Zuran Orb became the pool's
 *  first life-gain source. Never bypass this with a raw counter write. */
export function gainLife(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    amount: number
): GameAction[] {
    if (amount <= 0 || state.counters.cant_gain_life[playerId]) return [];
    // "Players can't gain life" statics (Sunspine Lynx): any battlefield,
    // any controller, abilitiesLost-gated — gainLife is the one chokepoint.
    if (state.players.some(p => (state.fields.battlefield[p] || []).some(c =>
        c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).preventsLifeGain === true))) return [];
    return [
        modifyCounter({ counterId: 'health', playerId, operation: 'add', value: amount }),
        modifyCounter({ counterId: 'life_gained_this_turn', playerId, operation: 'add', value: amount }),
        // Semantic event for "whenever you gain life" listeners — fired only
        // here, only when the gain actually happened (gates above returned).
        { type: 'LIFE_GAINED', payload: { playerId, amount } },
    ];
}

// ─── Shared card hooks & guard helpers ───────────────────────────────────────

/** The zones where an entity counts as IN PLAY for effect lifetimes — see
 *  EffectLifecycleOptions in dsls/shared.ts. Stack objects can carry effects
 *  in principle, so the stack counts. */
export const MTG_LIVE_FIELDS = ['battlefield', 'stack', 'command'];
/** Zones where an `inherited: true` trigger keeps living/firing (Flickerwisp's
 *  delayed return from exile; the future graveyard-resident triggers). */
export const MTG_INHERITED_FIELDS = ['exile', 'graveyard'];

/** The ACTIVE pending choice (head of the queue), or null. Delegates to the
 *  shared pending-choice pattern (promoted when HS's mulligan became its
 *  second client); MTG-typed here. */
export function pendingChoice(state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): MtgCardInstance | null {
    return sharedPendingChoice(state) as MtgCardInstance | null;
}

/** Rejection reason while a mid-resolution choice awaits its answer, or null.
 *  "During a resolution nobody has priority": a pending choice freezes EVERY
 *  player-facing action — including EXCHANGE_PRIORITY, so neither passes nor
 *  phases can advance — except the chooser's SUBMIT_CHOICE and mana abilities
 *  (ACTIVATE_MANA_ABILITY; CR 605.3a, so a "pay {N}" demand can actually be paid). The same
 *  rest-state-plus-guards shape as gameOverError and priority itself: dispatch
 *  always runs to completion, "waiting" is a state shape, never paused control
 *  flow. */
export function pendingChoiceError(state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): string | null {
    return sharedPendingChoiceError(state);
}

/** The combined halt-prefix for every player-facing guard — now shared (GA became
 *  its second consumer). Re-exported so existing `./utils.js` importers are unaffected. */
export { haltedError } from '@cardinal/engine/dsls/shared.js';

/** A creature's current power/toughness: template base folded through every
 *  applicable `kind: 'modifier'` effect (the shared fold — same machinery as
 *  Hearthstone's calculateAttack/calculateHealth, different stat vocabulary). */
/** The modifier rows that apply to `instance`, in (layer, order, regIndex)
 *  order — THE CR 613 fold spine, scoped to this pool's layers. */
function applicableModifiers(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance
): { eff: Effect; behavior: NonNullable<MtgCardDef['modifiers']>[string] }[] {
    const dsl = getMtgDsl();
    const LAYER_RANK: Record<string, number> = { '7a': 0, '7b': 1, '7c': 2 };
    return (state.effects ?? [])
        .map((eff, regIndex) => ({ eff, regIndex }))
        .filter(({ eff }) => modifierAppliesTo(dsl, state, eff, instance))
        .map(({ eff, regIndex }) => ({
            eff, regIndex,
            behavior: dsl.cards?.[eff.sourceTemplateId]
                ? getBehaviorByTemplateId(dsl, eff.sourceTemplateId).modifiers?.[eff.key]
                : undefined,
        }))
        .filter((x): x is { eff: Effect; regIndex: number; behavior: NonNullable<MtgCardDef['modifiers']>[string] } => x.behavior !== undefined)
        .sort((a, b) => {
            const la = LAYER_RANK[a.behavior.layer ?? '7c']!;
            const lb = LAYER_RANK[b.behavior.layer ?? '7c']!;
            if (la !== lb) return la - lb;
            if (a.eff.order !== b.eff.order) return a.eff.order - b.eff.order;
            return a.regIndex - b.regIndex;
        });
}

export function calculatePower(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance
): number {
    // Instance-first base: a hydrated card carries a template-equal copy, but
    // a COPY TOKEN with printed overrides (offspring's 1/1) carries its own.
    // A face-down permanent's base is 2 (CR 708.2) — set BEFORE the modifier
    // fold, so a pump/counter on a face-down creature still lands on top (2→3).
    let value = instance.counters?.faceDown === true
        ? 2
        : (((instance as unknown as Record<string, unknown>).power as number | undefined)
            ?? getCardBehavior(getMtgDsl(), instance).power ?? 0);
    // Layered fold (CR 613.4): 7a CDAs → 7b setters → 7c pumps, ties by
    // (order, registration); +1/+1 counters last (7d); consumer clamps.
    for (const { eff, behavior } of applicableModifiers(state, instance)) {
        if (behavior.calculatePower) value = behavior.calculatePower(value, state, instance, eff);
    }
    // CR 107.1b: power CAN be negative (Ray of Enfeeblement's -4/-1) — the
    // fold reports the true value; DAMAGE consumers clamp at 0 themselves
    // (a negative-power attacker assigns no damage) while crew/tapCreatures
    // sums keep the raw value (a negative-power creature reduces the total).
    return value + ((instance.counters?.plus1 as number | undefined) ?? 0);
}

export function calculateToughness(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance
): number {
    let value = instance.counters?.faceDown === true
        ? 2
        : (((instance as unknown as Record<string, unknown>).toughness as number | undefined)
            ?? getCardBehavior(getMtgDsl(), instance).toughness ?? 0);
    for (const { eff, behavior } of applicableModifiers(state, instance)) {
        if (behavior.calculateToughness) value = behavior.calculateToughness(value, state, instance, eff);
    }
    // CR 107.1b: toughness CAN be negative — the SBA reads "0 or less".
    return value
        + ((instance.counters?.plus1 as number | undefined) ?? 0);
}

/** One continuous-effect row applying to a permanent, flattened for the client's
 *  layer panel (dogfood #12). Sources are named/arted from `sourceEntityId`;
 *  the live source instance (an aura, an anthem lord) is `sourceInstanceId`.
 *  P/T contribution is classed as an additive delta or an absolute set (or
 *  neither — a characteristic-defining ability the client shows generically). */
export interface EffectOnCard {
    sourceInstanceId: string;
    sourceEntityId: string;
    layer: string;
    keywordsGranted: string[];
    keywordsRemoved: string[];
    power: { delta: number | null; set: number | null };
    toughness: { delta: number | null; set: number | null };
}

/** The continuous effects (auras, equipment, anthems, type/keyword changers)
 *  currently applying to `instance`, in CR 613 layer order — the same rows
 *  `calculatePower`/`hasKeyword` fold, exposed with their sources so the client
 *  can ITEMISE each layer without re-deriving the rules. Instance counters
 *  (faceDown, plus1, chosenType, copyOf) are read directly by the client and are
 *  NOT included here (they aren't state.effects). */
export function effectsOn(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance
): EffectOnCard[] {
    const classify = (
        fn: ((v: number, s: typeof state, i: MtgCardInstance, e: Effect) => number) | undefined,
        eff: Effect
    ): { delta: number | null; set: number | null } => {
        if (!fn) return { delta: null, set: null };
        const a = fn(0, state, instance, eff);
        const b = fn(5, state, instance, eff);
        if (a === b) return { delta: null, set: a };        // constant output ⇒ a setter (becomes N)
        if (b - 5 === a - 0) return { delta: a, set: null }; // constant offset ⇒ additive (+N)
        return { delta: null, set: null };                  // characteristic-defining / non-uniform
    };
    return applicableModifiers(state, instance).map(({ eff, behavior }) => ({
        sourceInstanceId: eff.sourceInstanceId,
        sourceEntityId: eff.sourceTemplateId,
        layer: behavior.layer ?? (behavior.grantKeywords || behavior.removeKeywords ? '6' : '7c'),
        keywordsGranted: behavior.grantKeywords ?? [],
        keywordsRemoved: behavior.removeKeywords ?? [],
        power: classify(behavior.calculatePower, eff),
        toughness: classify(behavior.calculateToughness, eff),
    }));
}

/**
 * Does this creature currently have `keyword`? Printed (the template boolean —
 * the keyword string doubles as the prop name) OR granted by any applicable
 * modifier effect's `grantKeywords` — the boolean sibling of the stat fold,
 * sharing its applicability rulebook (modifierAppliesTo). ALWAYS read keywords
 * through this, never the raw template prop.
 */
/** Layer-6 timestamp of an effect row's GRANT/REMOVAL as it applies to
 *  `target` (CR 613.7): registerModifier rows carry `counters.grantSeq`;
 *  attachment-borne grants (equipment/aura matchTarget rows) use the LIVE
 *  source's `attachedSeq` (the grant's timestamp is the attach, not the
 *  equipment's entry). Unknown age = -1 (treated oldest — a loss or removal
 *  of unknowable relative age beats it, the conservative reading). */
function layer6Timestamp(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    eff: Effect,
    target: MtgCardInstance
): number {
    if (typeof eff.counters?.grantSeq === 'number') return eff.counters.grantSeq;
    const src = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, eff.sourceInstanceId)?.entity as MtgCardInstance | undefined;
    if (src?.counters?.attachedTo === target.id && typeof src.counters?.attachedSeq === 'number') {
        return src.counters.attachedSeq;
    }
    return -1;
}

export function hasKeyword(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance,
    keyword: string
): boolean {
    const behavior = getCardBehavior(getMtgDsl(), instance);
    // Layer 6 in TIMESTAMP order (CR 613.7): printed keywords are the
    // baseline; "loses all abilities" (Oko's elk — abilitiesLostSeq),
    // grants, and removals then apply oldest-to-newest, latest wins.
    // A grant NEWER than the loss/removal sticks (Shore Up after
    // Shadowspear's strip; re-equipping an elked creature).
    type Ev = { seq: number; on: boolean };
    const events: Ev[] = [];
    if (instance.counters?.abilitiesLost === true) {
        events.push({ seq: (instance.counters?.abilitiesLostSeq as number | undefined) ?? 0, on: false });
    }
    for (const eff of state.effects ?? []) {
        if (!modifierAppliesTo(getMtgDsl(), state, eff, instance)) continue;
        if (!getMtgDsl().cards?.[eff.sourceTemplateId]) continue;
        const logic = getBehaviorByTemplateId(getMtgDsl(), eff.sourceTemplateId).modifiers?.[eff.key];
        if (logic?.grantKeywords?.includes(keyword)) events.push({ seq: layer6Timestamp(state, eff, instance), on: true });
        if (logic?.removeKeywords?.includes(keyword)) events.push({ seq: layer6Timestamp(state, eff, instance), on: false });
    }
    // Fold: printed baseline first (already silenced by a loss — the loss
    // event below re-asserts its place against LATER grants), then every
    // event oldest→newest; the latest event decides.
    // Keyword counters (CR 122.3): a creature with a `<keyword>Counter`
    // instance counter has that keyword — a lifelink/indestructible counter
    // (Metamorphosis Fanatic, Arwen). Accepts either a boolean flag or a
    // COUNT (CR 122.1 — counters are countable; Arwen removes one as a cost,
    // so it rides a number). Folded into the printed baseline, so "loses all
    // abilities" strips it like a printed keyword.
    const kwCounter = instance.counters?.[`${keyword}Counter`];
    let has = instance.counters?.abilitiesLost !== true
        && ((behavior as unknown as Record<string, unknown>)[keyword] === true
            || kwCounter === true
            || (typeof kwCounter === 'number' && kwCounter > 0));
    events.sort((a, b) => a.seq - b.seq);
    for (const ev of events) has = ev.on;
    return has;
}

/**
 * Universal targeting restrictions (CR 115): currently hexproof — an
 * opponent-controlled battlefield permanent with hexproof is an illegal target
 * for your spells and abilities. Layered ON TOP of per-card validateTargets at
 * three sites: CAST_SPELL, ACTIVATE_ABILITY, and RESOLVE_TOP_OF_STACK's fizzle
 * re-validation (which is what makes "Shore Up in response" save a creature by
 * the ordinary fizzle rule).
 */
/** Protection from a color (Mother/Giver of Runes): rows key
 *  'protection_from' with counters.color ('W'…'G', or 'C' for colorless). */
export function protectionColors(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    perm: MtgCardInstance
): string[] {
    const out: string[] = [];
    for (const eff of state.effects ?? []) {
        if (eff.key !== 'protection_from' || eff.targetId !== perm.id) continue;
        const c = eff.counters?.color as string | undefined;
        if (c) out.push(c);
    }
    return out;
}

export function targetingRestrictionError(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    targets: string[],
    casterId: string,
    sourceColors?: string[],
    /** The card types of the targeting SOURCE (an instant/sorcery spell) — for
     *  "protection from instants" (Hexdrinker). Only the CAST_SPELL site passes
     *  it; activated abilities are not "from an instant". */
    sourceTypes?: string[]
): string | null {
    for (const t of targets) {
        // Protection from everything (The One Ring): the sheltered PLAYER
        // cannot be targeted at all.
        if (state.players.includes(t) && t !== casterId
            && (state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'protection_everything' && e.targetId === t)) {
            return `Player '${t}' has protection from everything and can't be targeted.`;
        }
    }
    for (const t of targets) {
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
        if (!loc || loc.fieldName !== 'battlefield') continue;
        // Protection from [color]: can't be targeted by sources of it.
        if (sourceColors !== undefined) {
            const prot = protectionColors(state, loc.entity as MtgCardInstance);
            if (prot.length > 0) {
                const effective = sourceColors.length === 0 ? ['C'] : sourceColors;
                if (effective.some(c => prot.includes(c))) {
                    return `'${(loc.entity as MtgCardInstance).name}' has protection and can't be targeted by that.`;
                }
            }
        }
        // Protection from everything (Hexdrinker level 8+): the sheltered
        // PERMANENT can't be targeted by anything (the player-level check above
        // covers The One Ring's player).
        if ((state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'protection_everything' && e.targetId === t)) {
            return `'${(loc.entity as MtgCardInstance).name}' has protection from everything and can't be targeted.`;
        }
        // Protection from a card TYPE (Hexdrinker's "protection from instants"):
        // a spell of that type can't target it. Rows key 'protection_from_type'
        // with counters.cardType.
        if (sourceTypes !== undefined && sourceTypes.length > 0) {
            const protType = (state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'protection_from_type'
                && e.targetId === t && sourceTypes.includes(e.counters?.cardType as string));
            if (protType) return `'${(loc.entity as MtgCardInstance).name}' has protection and can't be targeted by that.`;
        }
        // Protection from spells that are one or more colors (Emrakul, the
        // Aeons Torn): can't be targeted by a colored SPELL. `sourceTypes`
        // being present is the "the source is a spell being cast" signal (only
        // the CAST_SPELL sites pass it — an activated ability, even a colored
        // source's, does not); a non-empty `sourceColors` makes it colored. A
        // colorless spell (Emrakul itself, Ugin) passes this untouched.
        if (sourceTypes !== undefined && sourceColors !== undefined && sourceColors.length > 0
            && (state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'protection_from_colored_spells' && e.targetId === t)) {
            return `'${(loc.entity as MtgCardInstance).name}' has protection from colored spells and can't be targeted by that.`;
        }
        if (loc.playerId !== casterId && hasKeyword(state, loc.entity as MtgCardInstance, 'hexproof')) {
            return `'${(loc.entity as MtgCardInstance).name}' has hexproof and can't be targeted by your spells or abilities.`;
        }
        // Shroud blocks EVERYONE's targeting, including its own controller's.
        if (hasKeyword(state, loc.entity as MtgCardInstance, 'shroud')) {
            return `'${(loc.entity as MtgCardInstance).name}' has shroud and can't be targeted.`;
        }
    }
    return null;
}

/** isExpired for triggers whose source must be on the battlefield. */
export const expireSourceNotOnBattlefield = (
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    effect: Effect
): boolean => {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
    return !loc || loc.fieldName !== 'battlefield';
};

/**
 * THE "becomes the target of a spell or ability" DETECTOR — the shared recipe
 * behind Valiant (Heartfire/Emberheart), Leovold, Nadu, Phantasmal Image's
 * skittish clause, and Bonecrusher's Stomp. A trigger declares the relevant
 * events in its own `on:` (STATIC data the engine keys on — this helper can't
 * set it): `['SPELL_CAST', 'ACTIVATE_ABILITY']` and, for a "spell OR ability"
 * card that must also see TRIGGERED-ability targets, `'ABILITY_TARGETED'` (the
 * semantic marker `stampTriggerTargets` emits). Given the firing action, this
 * returns the DISTINCT ids among the action's targets that (a) pass the
 * `by`-actor relationship and (b) match `match` — i.e. "which of my objects
 * just became targeted." Empty ⇒ the trigger doesn't fire.
 *
 * The load-bearing subtlety it centralizes: the ACTOR is
 * `action.payload?.playerId ?? action.playerId` — a triggered ability carries
 * its controller in the payload, a cast/activation in `action.playerId`.
 * Deriving it by hand (just `action.playerId`) silently misreads every
 * ABILITY_TARGETED event; folding it here removes that footgun.
 */
export function becameTargeted(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    self: MtgCardInstance,
    action: GameAction,
    opts: {
        /** Actor relationship to `self`'s controller (default 'any'). */
        by?: 'you' | 'opponents' | 'any';
        /** Only count spells, not abilities (Bonecrusher's "target of a spell"). */
        spellsOnly?: boolean;
        /** Which targeted ids count (default: `self` itself). Receives the
         *  controller so "you or a permanent you control" / "a creature you
         *  control" matchers stay one-liners. */
        match?: (
            state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
            targetId: string,
            controller: string,
        ) => boolean;
    } = {}
): string[] {
    if (opts.spellsOnly && action.type !== 'SPELL_CAST') return [];
    const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
    if (!controller) return [];
    const actor = (action.payload?.playerId as string | undefined) ?? action.playerId;
    const by = opts.by ?? 'any';
    if (by === 'you' && actor !== controller) return [];
    if (by === 'opponents' && (!actor || actor === controller)) return [];
    const match = opts.match ?? ((_s, id) => id === self.id);
    const targets = (action.payload?.targets as string[] | undefined) ?? [];
    const hit: string[] = [];
    const seen = new Set<string>();
    for (const t of targets) {
        if (seen.has(t)) continue;
        seen.add(t);
        if (match(state, t, controller)) hit.push(t);
    }
    return hit;
}

/**
 * Mints an ability TEMPLATE (a `types: ['ability']` entry in `cards`) as a
 * pseudo-entity on the stack — the shared machinery behind both activated
 * abilities (ACTIVATE_ABILITY) and triggered abilities (trigger handles). The
 * stack object carries its controller, targets, and source permanent exactly
 * like a spell does; RESOLVE_TOP_OF_STACK treats it identically, and its
 * terminal step (the ability cardType's resolveSpell) makes it cease to exist
 * instead of visiting a graveyard.
 */
export function mintAbilityOnStack(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    abilityId: string,
    sourceId: string,
    controllerId: string,
    targets: string[],
    // REQUIRED disambiguator: sibling mints computed against the same snapshot
    // read the same seq (two Swiftspears' prowess on one cast — realized), so
    // every caller must supply something unique within its pass: a trigger
    // handle passes its firing `index`, a resolution passes the resolving
    // instance's id. Compile-enforced — an optional default was discipline,
    // and discipline is how B1 happened (spec §4.1a).
    uniq: string | number,
    extraCounters: Record<string, number | boolean | string> = {}
): GameAction[] {
    const template = getMtgDsl().cards![abilityId]!;
    const { base: seq, bump } = mintFromSeq(state);
    return [
        placeEntity({
            entity: {
                id: `ability_${abilityId}_${seq}_${uniq}`,
                entityId: abilityId,
                name: template.name,
                types: template.types,
                counters: { controller: controllerId, targets: targets.join(','), source: sourceId, ...extraCounters },
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: 'stack',
        }),
        bump,
    ];
}

/**
 * THE TARGETED-TRIGGER PATTERN's second half. A triggered ability that
 * targets ("Blood Artist … target player", reflexive damage riders) is
 * minted onto the stack by its trigger handle WITH `targetsPending: true`
 * (keeping APNAP/LIFO order exact — the mint happens in the firing's group
 * replay), and the handle posts a choice; the choice's resolver calls this
 * to stamp the chosen targets onto the FIRST still-pending instance of that
 * ability and emit the semantic ABILITY_TARGETED event ("becomes the target"
 * triggers — Leovold — observe it). FIFO answering matches FIFO minting, so
 * first-pending is the right instance. The freeze guarantees the ability
 * cannot resolve (or be responded to) before its targets exist.
 */
export function stampTriggerTargets(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    abilityTemplate: string,
    targets: string[]
): GameAction[] {
    const pending = state.fields.stack.find(c => c.entityId === abilityTemplate && c.counters?.targetsPending === true);
    if (!pending) {
        // ALWAYS a bug, never a rules state (batch 9 C follow-up): the mint and
        // the aim choice post TOGETHER under the choice freeze, so the pending
        // ability cannot legitimately be gone when the answer stamps it. The
        // old silent `return []` made the ability fizzle with no target and no
        // trace — reported in play as "clicked the target, nothing happened".
        throw new Error(`stampTriggerTargets: no pending '${abilityTemplate}' on the stack to stamp `
            + `(stack: [${state.fields.stack.map(c => `${c.entityId}${c.counters?.targetsPending ? '*' : ''}`).join(', ')}])`);
    }
    return [
        modifyEntityCounter({ entityId: pending.id, counterKey: 'targets', operation: 'set', value: targets.join(',') }),
        modifyEntityCounter({ entityId: pending.id, counterKey: 'targetsPending', operation: 'set', value: false }),
        { type: 'ABILITY_TARGETED', payload: { playerId: pending.counters!.controller, targets, sourceId: pending.id } } as GameAction,
        // Triggered abilities ransom warded targets too.
        ...wardChallenges(state, pending.counters!.controller as string, targets, pending.id, 'ability'),
    ];
}

/** THE targeted-trigger "may"-DECLINE path — the counterpart to
 *  `stampTriggerTargets`. When the aim choice declines an "up to one target"
 *  ability (She-Hulk, Ugin, Eternal Witness, Loran, Aang's Iceberg), the
 *  would-be ability leaves the stack: scan for the FIRST still-`targetsPending`
 *  mint of `abilityTemplate` (FIFO answering matches FIFO minting) and
 *  removeEntity it. Returns [] if none is pending (the mint already resolved or
 *  was answered) — same no-op the hand-rolled scans gave. */
export function declineTriggerTargets(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    abilityTemplate: string
): GameAction[] {
    const pending = state.fields.stack.find(c => c.entityId === abilityTemplate && c.counters?.targetsPending === true);
    return pending ? [removeEntity({ entityId: pending.id })] : [];
}

/** "Exile up to one target permanent that's one or more colors" as a declinable
 *  targeted trigger (She-Hulk shape). Mints the card's `exile_colored` ability
 *  (`targetsPending`) onto the stack and posts its `aim` choice; the aim choice
 *  either `stampTriggerTargets` (a hit) or removes the pending mint (the "up to
 *  one" decline). `templateId` names the card whose lifted `exile_colored`
 *  ability + `aim` choice to drive (Ugin, Eye of the Storms) — passed in so this
 *  util hardcodes no card id. Shared by BOTH of that card's exile abilities:
 *  the cast-time rider (CAST_SPELL, source = the spell) and the battlefield
 *  "whenever you cast a colorless spell" trigger (source = the permanent). */
export function postUginColoredExile(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    templateId: string,
    sourceId: string,
    controllerId: string,
    uniq: string | number
): GameAction[] {
    return [
        ...mintAbilityOnStack(state, abilityTemplateId(templateId, 'exile_colored'),
            sourceId, controllerId, [], uniq, { targetsPending: true }),
        ...postChoice(state, choiceTemplateId(templateId, 'aim'), controllerId, {}, uniq),
    ];
}

/** Zirda's static (CR-faithful floor): non-mana activated-ability costs are
 *  reduced by each controlled permanent's `reduceAbilityCost`, but never
 *  below ONE mana total (generic-only reduction; a cost that would hit {0}
 *  keeps {1}). */
export function foldAbilityCostReduction(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    cost: string,
    source?: MtgCardInstance
): string {
    let cut = 0;
    // The "can't reduce below one mana" floor is OPT-IN (Zirda, Forensic have
    // the clause; Mutagen Man does not) — requested only by a reducer that
    // actually contributes AND carries `abilityCostFloor`.
    let floorRequested = false;
    for (const perm of state.fields.battlefield[playerId] || []) {
        if (perm.counters?.abilitiesLost === true) continue;
        const b = getCardBehavior(getMtgDsl(), perm);
        const flat = b.reduceAbilityCost ?? 0;
        // Scoped reduction (Forensic Gadgeteer: only ARTIFACT abilities; Mutagen
        // Man: only artifact TOKENS) — consulted when the activation source is known.
        const scoped = (b.reduceAbilityCostFor && source) ? b.reduceAbilityCostFor(state, source) : 0;
        if (flat + scoped > 0) {
            cut += flat + scoped;
            if (b.abilityCostFloor) floorRequested = true;
        }
    }
    if (cut === 0 || cost === '') return cost;
    const p = parseCost(cost);
    const pips = p.colored.length + (p.phyrexian?.length ?? 0) + (p.hybrid?.length ?? 0);
    const floor = (pips > 0 || !floorRequested) ? 0 : Math.min(1, p.generic);
    return serializeCost({ ...p, generic: Math.max(floor, p.generic - cut) });
}

/** Every ward magnitude protecting `perm` right now: printed ward
 *  (abilitiesLost-gated) + each applicable row's grantWard (Lavaspur). One
 *  pay-or-counter challenge posts PER value (each ward triggers separately). */
export function wardValues(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    perm: MtgCardInstance
): number[] {
    const out: number[] = [];
    const printed = getCardBehavior(getMtgDsl(), perm).ward;
    if (printed !== undefined && perm.counters?.abilitiesLost !== true) out.push(printed);
    for (const eff of state.effects ?? []) {
        if (!modifierAppliesTo(getMtgDsl(), state, eff, perm)) continue;
        if (!getMtgDsl().cards?.[eff.sourceTemplateId]) continue;
        const w = getBehaviorByTemplateId(getMtgDsl(), eff.sourceTemplateId).modifiers?.[eff.key]?.grantWard;
        if (w !== undefined) out.push(w);
    }
    return out;
}

/**
 * THE WARD PATTERN: called from every targeting site's EXECUTE (CAST_SPELL,
 * ACTIVATE_ABILITY, stampTriggerTargets) — for each target that is a
 * battlefield permanent of an opponent with ward, post a ward_ransom
 * pay-or-counter challenge to the ACTOR (pay through planAndPay, or the
 * stack object is countered: SPELL_COUNTERED for spells, removeEntity for
 * abilities).
 */
export function wardChallenges(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    actorId: string,
    targets: string[],
    stackObjectId: string,
    kind: 'spell' | 'ability'
): GameAction[] {
    const actions: GameAction[] = [];
    let i = 0;
    for (const t of targets) {
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId === actorId) continue;
        for (const amount of wardValues(state, loc.entity as MtgCardInstance)) {
            actions.push(...postChoice(state, 'ward_ransom', actorId, {
                stackObject: stackObjectId, amount, kind,
            }, `${stackObjectId}_${t}_${i++}`));
        }
        // Ward — Pay N life (Sedgemoor Witch): same ransom template, the
        // `life` flag switches the payment arm.
        const perm = loc.entity as MtgCardInstance;
        const wl = getCardBehavior(getMtgDsl(), perm).wardLife;
        if (wl !== undefined && perm.counters?.abilitiesLost !== true) {
            actions.push(...postChoice(state, 'ward_ransom', actorId, {
                stackObject: stackObjectId, amount: wl, kind, life: true,
            }, `${stackObjectId}_${t}_${i++}`));
        }
        // Ward — Discard a card (Graveyard Trespasser): the ward_toll pick,
        // because the payment is a hand-card choice, not a confirm.
        const wd = getCardBehavior(getMtgDsl(), perm).wardDiscard;
        if (wd !== undefined && perm.counters?.abilitiesLost !== true) {
            actions.push(...postChoice(state, 'ward_toll', actorId, {
                stackObject: stackObjectId, amount: wd, kind,
            }, `${stackObjectId}_${t}_${i++}`));
        }
        // Modifier-granted "Ward — Pay N life" (Hexing Squelcher's team ward) —
        // the mirror of wardValues' grantWard loop, posting the life arm.
        for (const eff of state.effects ?? []) {
            if (!modifierAppliesTo(getMtgDsl(), state, eff, perm)) continue;
            if (!getMtgDsl().cards?.[eff.sourceTemplateId]) continue;
            const gwl = getBehaviorByTemplateId(getMtgDsl(), eff.sourceTemplateId).modifiers?.[eff.key]?.grantWardLife;
            if (gwl !== undefined) {
                actions.push(...postChoice(state, 'ward_ransom', actorId, {
                    stackObject: stackObjectId, amount: gwl, kind, life: true,
                }, `${stackObjectId}_${t}_${i++}`));
            }
        }
    }
    return actions;
}

/** Actions that post a pending choice. Delegates to the shared pattern with
 *  the MTG dsl bound; the REQUIRED `uniq` disambiguator survives here —
 *  see mintAbilityOnStack / spec §4.1a (B1: two Nemesis reflections off one
 *  combat batch read the same seq; identical ids made one SUBMIT's
 *  REMOVE_ENTITY erase both choices). Compile-enforced.
 */
export function postChoice(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    choiceId: string,
    chooserId: string,
    params: Record<string, number | boolean | string>,
    uniq: string | number
): GameAction[] {
    return sharedPostChoice(getMtgDsl(), state, choiceId, chooserId, params, uniq);
}

/** THE empty-universe-skip discipline (spec §9, THE TOTALITY LAW), named. Posts
 *  the choice ONLY when `satisfiable` — i.e. when its answer universe is
 *  non-empty (there is a legal answer). When it is not, the choice is never
 *  posted (no unsatisfiable freeze); instead the caller's `orElse` runs — [] to
 *  skip entirely (Emperor of Bones' empty-graveyard reap), or a fallback action
 *  when the "may" still does something (Fear of Missing Out loots: empty hand ⇒
 *  no discard choice, but still draw). A poster that computes `satisfiable` and
 *  routes through this keeps the totality discipline checkable at a glance. */
export function postChoiceIfSatisfiable(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    choiceId: string,
    chooserId: string,
    params: Record<string, number | boolean | string>,
    uniq: string | number,
    satisfiable: boolean,
    orElse: GameAction[] = []
): GameAction[] {
    return satisfiable ? postChoice(state, choiceId, chooserId, params, uniq) : orElse;
}

// ─── Combat damage assignment ────────────────────────────────────────────────

/** Does this creature deal combat damage in the given step? First/double
 *  strikers deal in the FIRST step; everyone except first-strike-only deals in
 *  the REGULAR step (double strike deals in both — CR 510.5). */
export function dealsInStep(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    creature: MtgCardInstance,
    step: 'first' | 'regular'
): boolean {
    const first = hasKeyword(state, creature, 'firstStrike');
    const double = hasKeyword(state, creature, 'doubleStrike');
    return step === 'first' ? (first || double) : (!first || double);
}

/** Any combatant with first/double strike? Decides whether the first-strike
 *  combat damage step exists at all (CR 510.5). */
export function anyFirstStrikers(state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): boolean {
    return state.players.some(pid => (state.fields.battlefield[pid] || []).some(c =>
        (c.counters?.attacking || c.counters?.blocking)
        && (hasKeyword(state, c, 'firstStrike') || hasKeyword(state, c, 'doubleStrike'))));
}

/** Lethal damage still needed to finish this blocker (CR 702.19e: existing
 *  marked damage counts toward lethal for trample assignment). */
export function lethalRemaining(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    blocker: MtgCardInstance,
    /** The damage source, when known: a deathtouch attacker only ever needs
     *  to assign 1 as "lethal" (CR 510.1d). */
    attacker?: MtgCardInstance
): number {
    const plain = Math.max(0, calculateToughness(state, blocker) - ((blocker.counters?.damage as number | undefined) ?? 0));
    if (attacker && hasKeyword(state, attacker, 'deathtouch')) return Math.min(plain, 1);
    return plain;
}

/** Attackers whose damage division is a real decision IN THIS STEP: blocked by
 *  2+ survivors, or a TRAMPLER with any blockers (lethal-vs-overkill split is
 *  the attacker's call). One non-trample blocker → forced; zero → the
 *  blocked/unblocked rule decides. */
export function attackersNeedingDivision(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    step: 'first' | 'regular'
): string[] {
    const active = state.turnState.activePlayerId!;
    const defender = state.players.find(p => p !== active);
    if (!defender) return [];
    const defenderBoard = state.fields.battlefield[defender] || [];
    return (state.fields.battlefield[active] || [])
        .filter(a => a.counters?.attacking && dealsInStep(state, a, step))
        .filter(a => {
            const blockers = defenderBoard.filter(b => b.counters?.blocking === a.id).length;
            return blockers >= 2 || (blockers >= 1 && hasKeyword(state, a, 'trample'));
        })
        .map(a => a.id);
}

/**
 * The combat damage batch (CR 510): every assignment from every attacker and
 * blocker, emitted as ONE list so the whole step lands simultaneously — the
 * death SBA sweeps only after the entire batch, so a double-blocked attacker
 * still kills its chosen blocker while dying to the combined return damage.
 * `divisions` carries the attacking player's chosen split for multi-blocked
 * attackers (blocker id → damage; omitted blockers take 0); single-blocked
 * attackers are forced (full power to the blocker), unblocked ones hit the
 * attack's objective, and a blocked attacker whose blockers all died deals
 * nothing (CR 510.1c — the sticky `blocked` mark) unless it tramples
 * (CR 510.1e). Trample division may include the objective once every blocker
 * is assigned lethal.
 */
export function assignCombatDamage(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    divisions: Record<string, Record<string, number>>,
    step: 'first' | 'regular' = 'regular'
): GameAction[] {
    const actions: GameAction[] = [];
    const active = state.turnState.activePlayerId!;
    const defender = state.players.find(p => p !== active);
    if (!defender) return actions;
    const defenderBoard = state.fields.battlefield[defender] || [];

    for (const attacker of state.fields.battlefield[active] || []) {
        if (!attacker.counters?.attacking) continue;
        const attackerDeals = dealsInStep(state, attacker, step);
        const power = Math.max(0, calculatePower(state, attacker)); // modifier-aware; negative assigns 0 (CR 107.1b)
        const blockers = defenderBoard.filter(b => b.counters?.blocking === attacker.id);
        const trample = hasKeyword(state, attacker, 'trample');
        // The attack's objective: the declared planeswalker if it's still on
        // the battlefield, the defending player if none was declared, NOTHING
        // if the declared walker left (CR 506.4c — the attack punches air).
        const declared = (attacker.counters?.attackTarget as string | undefined) || '';
        // The declared objective: a planeswalker the defender controls, or a
        // BATTLE the attacker assaults (CR 310) — both take the damage lane.
        const objective = declared
            ? (['planeswalker', 'battle'].includes(battlefieldTargetType(state, declared) ?? '') ? declared : null)
            : defender;

        if (blockers.length === 0) {
            // Unblocked → the objective. Blocked-with-dead-blockers → nothing…
            // UNLESS trample: the trampler assigns everything to the objective
            // (CR 510.1e), the one case where "blocked" doesn't mean stopped.
            if (attackerDeals && power > 0 && objective && (!attacker.counters?.blocked || trample)) {
                actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: objective, amount: power, sourceId: attacker.id, combat: true } });
            }
            continue;
        }
        if (attackerDeals) {
            const division = (blockers.length === 1 && !trample)
                ? { [blockers[0]!.id]: power }
                : (divisions[attacker.id] ?? {});
            for (const [targetId, assigned] of Object.entries(division)) {
                if (assigned > 0) {
                    actions.push({ type: 'DAMAGE_TARGET', payload: { targetId, amount: assigned, sourceId: attacker.id, combat: true } });
                }
            }
        }
        for (const blocker of blockers) {
            if (!dealsInStep(state, blocker, step)) continue;
            const blockerPower = Math.max(0, calculatePower(state, blocker)); // negative assigns 0
            if (blockerPower > 0) {
                actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: attacker.id, amount: blockerPower, sourceId: blocker.id, combat: true } });
            }
        }
    }
    return actions;
}

/** The full runtime-counter reset for a creature entering the battlefield —
 *  fresh, untapped, sick, unmarked. Shared by the creature cardType's
 *  resolveSpell and token minting. */
export function enterBattlefieldReset(entityId: string): GameAction[] {
    return [
        modifyEntityCounter({ entityId, counterKey: 'tapped', operation: 'set', value: false }),
        modifyEntityCounter({ entityId, counterKey: 'summoningSickness', operation: 'set', value: true }),
        modifyEntityCounter({ entityId, counterKey: 'damage', operation: 'set', value: 0 }),
        modifyEntityCounter({ entityId, counterKey: 'attacking', operation: 'set', value: false }),
        modifyEntityCounter({ entityId, counterKey: 'blocking', operation: 'set', value: '' }),
        modifyEntityCounter({ entityId, counterKey: 'blocked', operation: 'set', value: false }),
        // A re-entering card is a NEW OBJECT (CR 400.7): +1/+1 counters from
        // its previous life must not persist through a bounce-and-recast.
        // (The old exile-on-death rider needs no reset here anymore: as a
        // replacement EFFECT it anchors to its target and the liveness sweep
        // removes it the moment the creature leaves the battlefield.)
        modifyEntityCounter({ entityId, counterKey: 'plus1', operation: 'set', value: 0 }),
        // As-enters decisions re-arm on re-entry (CR 400.7 — new object): a
        // blinked/reanimated Phantasmal Image gets a FRESH copy choice, so its
        // shell needs the SBA exemption again. If the resolved stamp survived
        // re-entry, the premature-death bug would return on exactly that path
        // (caught in review before it shipped — locked by the card's re-entry
        // test).
        modifyEntityCounter({ entityId, counterKey: 'asEntersResolved', operation: 'set', value: false }),
    ];
}

/**
 * THE battlefield-entry chokepoint: every way a permanent ENTERS the
 * battlefield — spell resolution (creature/planeswalker/artifact/enchantment
 * cardType `resolveSpell`s), PLAY_LAND, token minting, and future
 * reanimation/blink/cheat-into-play effects — composes its entry through this
 * one helper, so def data (`entersTapped`, printed abilities, loyalty) and,
 * downstream, `kind: 'replacement'` entry-modification effects can never be
 * bypassed by a new entry path. (Attached-token minting is the deliberate
 * exception: an attachment enters with no combat state — see
 * mintAttachedToken.)
 *
 * Emits, in order: runtime-counter initialization (full combat reset for
 * creatures; freshness for everything else), stale per-turn latch resets,
 * printed-ability registration, `entersTapped` def data, then the move onto
 * the battlefield (skipped via `placed` for entities created there by
 * PLACE_ENTITY).
 */
export function enterBattlefield(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: { id: string; entityId: string; counters?: MtgInstanceCounters },
    controllerId: string,
    opts: { placed?: boolean } = {}
): GameAction[] {
    const behavior = getBehaviorByTemplateId(getMtgDsl(), instance.entityId);

    // Weathered Runestone lockdown: "Nonland permanent cards in graveyards and
    // libraries can't enter the battlefield." Consulted at THE entry
    // chokepoint: when the entering instance currently sits in a graveyard or
    // library and isn't a land card, a lockdown static on ANY battlefield
    // voids the entry (the mover's remaining actions still apply). Flows that
    // place directly without this helper (manifest) are out of scope — noted
    // on the card.
    {
        const origin = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.fieldName;
        if ((origin === 'graveyard' || origin === 'deck') && !behavior.types.includes('land')
            && state.players.some(p => (state.fields.battlefield[p] || []).some(c =>
                c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).graveyardLibraryLockdown === true))) {
            return [];
        }
    }

    const actions: GameAction[] = [];

    if (behavior.types.includes('creature')) {
        actions.push(...enterBattlefieldReset(instance.id));
    } else {
        // Non-creature permanents enter untapped (unless entersTapped below)
        // — and SUMMONING-SICK: sickness is read only through live creature
        // types (CR 302.6), so it is inert on a land or artifact UNLESS a
        // layer-4 effect animates it this turn (Celestial Colonnade may not
        // attack or {T} the turn it arrives animated).
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'tapped', operation: 'set', value: false }));
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'summoningSickness', operation: 'set', value: true }));
    }

    // "Each turn" latches track the OBJECT: a re-entering card is a new
    // object (CR 400.7), so stale activation latches from a previous life on
    // the battlefield reset too.
    for (const key of Object.keys(instance.counters ?? {})) {
        if (key.startsWith('activations_') && instance.counters![key]) {
            actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: key, operation: 'set', value: 0 }));
        }
    }
    if (instance.counters?.deathtouched) {
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'deathtouched', operation: 'set', value: false }));
    }
    if (instance.counters?.abilitiesLost) {
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'abilitiesLost', operation: 'set', value: false }));
    }

    if (behavior.types.includes('planeswalker')) {
        actions.push(
            modifyEntityCounter({ entityId: instance.id, counterKey: 'loyalty', operation: 'set', value: behavior.loyalty ?? 0 }),
            modifyEntityCounter({ entityId: instance.id, counterKey: 'activations_loyalty', operation: 'set', value: 0 }),
        );
    }
    if (behavior.types.includes('battle')) {
        // CR 310: a battle enters with its printed defense (the loyalty pattern).
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'defense', operation: 'set', value: behavior.defense ?? 0 }));
    }

    // Kumano chapter II / Etching stamps: "when you NEXT cast a creature
    // spell this turn, it enters with an additional +1/+1 counter." Consumed
    // in FULL here (stacked stamps all attach to the same next creature) —
    // gated on STACK origin so reanimation/land plays/tokens never consume.
    // (Model note: consumption is at ENTRY; a countered creature spell leaves
    // the stamp for the next one — a slight kindness vs. paper.)
    {
        const originZone = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.fieldName;
        const pending = state.counters.pending_creature_entry_counters[controllerId] ?? 0;
        if (originZone === 'stack' && pending > 0 && behavior.types.includes('creature')) {
            actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: pending }));
            actions.push(modifyCounter({ counterId: 'pending_creature_entry_counters', playerId: controllerId, operation: 'set', value: 0 }));
        }
    }

    // "Entered the battlefield this turn" queries (The Wandering Emperor's
    // instant-speed loyalty; future revolt-style checks) read this exact
    // stamp — summoning sickness is NOT a proxy (it persists into the
    // opponent's turn when the permanent entered on its controller's own).
    actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'enteredOnTurn', operation: 'set', value: state.turnState.turnNumber }));

    // SAME-ID RE-ENTRY (immediate blink): Ephemerate / Displacer Kitten /
    // Skycoach Conductor exile a permanent and return it under the SAME
    // instance id in ONE settle batch, so no boundary sweep runs between the
    // exile and the re-entry to retire the previous life's effect rows. The
    // returning permanent is a NEW OBJECT (CR 400.7): drop any source-anchored
    // rows from its prior life here, BEFORE registerPrintedAbilities re-mints
    // them — otherwise the re-registration collides with the still-present
    // trigger/modifier/replacement row (ADD_EFFECT's uniqueness-by-construction
    // guard, §4.1a). Same idiom as becomeCopyOf / transformTo /
    // exileAndReturnTransformed. Computed from the pre-batch snapshot, so it is
    // a no-op on a fresh entry (no prior rows) and on delayed-return blink
    // (Flickerwisp/Phelia — the boundary sweep already cleared them), and it
    // never touches a row this same batch added (not yet in the snapshot).
    for (const eff of state.effects ?? []) {
        if (eff.sourceInstanceId === instance.id) {
            actions.push(removeEffect({ instanceId: eff.instanceId }));
        }
    }

    actions.push(...registerPrintedAbilities(instance.id, instance.entityId));

    if (behavior.entersTapped
        || (behavior.entersTappedIf !== undefined && behavior.entersTappedIf(state, controllerId))
        // Venom Blast (Spider-Woman): an OPPONENT's static forces this
        // artifact/creature to enter tapped. Scanned here — the one entry
        // chokepoint — beside the self-only entersTapped, not as a replacement
        // (a replacement on tapped→false can't tell entry from untapping).
        || ((behavior.types.includes('artifact') || behavior.types.includes('creature'))
            && state.players.some(p => p !== controllerId
                && (state.fields.battlefield[p] || []).some(c =>
                    c.counters?.abilitiesLost !== true
                    && getCardBehavior(getMtgDsl(), c).opponentsPermanentsEnterTapped === true)))) {
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'tapped', operation: 'set', value: true }));
    }
    // Fixed entry counters (Baloth Prime's six stun counters) — the static
    // analogue of a token's enterCounters.
    for (const [key, value] of Object.entries(behavior.entersWithCounters ?? {})) {
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: key, operation: 'set', value }));
    }

    // Prepare (MH3): the permanent enters already prepared (a `prepared`
    // instance counter CAST_PREPARED_SPELL reads and clears on cast).
    if (behavior.entersPrepared) {
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'prepared', operation: 'set', value: true }));
    }
    // Arena of Glory: a creature spell paid with haste-rider mana was stamped
    // `gainsHaste` at cast — grant haste until end of turn as it enters. The
    // modifier is anchored to the creature (targetId), so it survives Arena
    // leaving play and expires at cleanup (untilEndOfTurn). Clear the stamp so
    // a later re-entry (blink) doesn't re-grant.
    if (instance.counters?.gainsHaste) {
        const { base: seq, bump } = mintFromSeq(state, 1);
        actions.push(bump);
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'gainsHaste', operation: 'set', value: false }));
        actions.push(addModifier({ modifier: {
            instanceId: `arena_haste_${instance.id}_${seq}`,
            sourceInstanceId: instance.id, sourceTemplateId: 'arena_of_glory',
            modifierKey: 'arena_haste', layer: 0, targetId: instance.id,
        } }));
    }
    // Serra Paragon's rider (the `graveyardRecast.rider` flag): a permanent
    // recast/played from the graveyard via Serra was stamped `paragonRider` at
    // cast/play. Grant it the "this turn, if it would
    // be put into a graveyard from the battlefield, exile it and you gain 2
    // life" rider as it enters (an exile_on_death replacement — the Oracle's
    // "this turn" == untilEndOfTurn), then clear the stamp so a later re-entry
    // (blink) doesn't re-grant. Same shape as gainsHaste above; the entry
    // chokepoint catches BOTH the spell recast (resolution) and the land play.
    if (instance.counters?.paragonRider) {
        const rider = instance.counters.paragonRider as string;
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: 'paragonRider', operation: 'set', value: '' }));
        actions.push(...exileOnDeathEffect(state, { instanceId: instance.id, templateId: instance.entityId }, instance.id, { player: rider, amount: 2 }));
    }

    if (!opts.placed) {
        actions.push(moveEntity({ entityId: instance.id, toField: 'battlefield', toPlayerId: controllerId }));
    }
    // The semantic entry event — ETB triggers key on it (Baleful Strix,
    // Solitude's evoke sacrifice). Emitted AFTER the move so the newly
    // registered triggers are live and their source is on the battlefield.
    // `fromField` is entry PROVENANCE (Twilight Diviner's "entered from a
    // graveyard") — the instance's zone at compute time, absent for tokens
    // placed in the same batch.
    // Day/Night (CR 726.1a / 726.4, at THE entry chokepoint): the first
    // daybound permanent makes it day; a daybound permanent entering at
    // night enters transformed to its night face (before the entry event,
    // so the NIGHT face's ETB triggers are the ones that fire).
    if (behavior.daybound) {
        if ((state.counters.day_night ?? '') === '') {
            actions.push(modifyCounter({ counterId: 'day_night', operation: 'set', value: 'day' }));
        } else if (state.counters.day_night === 'night') {
            actions.push(...transformTo(state, instance.id, behavior.daybound.night));
        }
    }
    const fromField = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.fieldName;
    actions.push({ type: 'PERMANENT_ENTERED', payload: { entityId: instance.id, controllerId, ...(fromField ? { fromField } : {}) } });
    return actions;
}

/** Register a template's printed abilities on an instance entering the
 *  battlefield: declared `triggers` (the HS minion pattern) and
 *  `staticAbilities` (self-targeting continuous modifiers, e.g. Tempest
 *  Djinn). Shared by cast creatures and minted tokens so the two entry paths
 *  can never diverge (the token-arrives-inert lesson from the repo review). */
export function registerPrintedAbilities(instanceId: string, templateId: string): GameAction[] {
    const behavior = getBehaviorByTemplateId(getMtgDsl(), templateId);
    // MTG's modifier policy: only the keys listed in `staticAbilities` register on
    // entry, each self-targeted UNLESS flagged `aura` — an aura registers without a
    // targetId so its beneficiaries are selected live by matchTarget (Monster Role
    // matches whatever its attachedTo counter names).
    const actions = registerEntityEffects(instanceId, templateId, behavior,
        b => (b.staticAbilities ?? []).map(key => ({ key, targetSelf: b.modifiers?.[key]?.aura !== true })));
    // Printed replacement effects (Dauthi Voidwalker): kind:'replacement'
    // rows anchored to the SOURCE — the liveness sweep retires them when the
    // permanent leaves play. Keys dispatch through MTG_REPLACEMENTS.
    for (const key of behavior.replacements ?? []) {
        actions.push(addEffect({ effect: {
            instanceId: `${key}_${instanceId}`,
            sourceInstanceId: instanceId,
            sourceTemplateId: templateId,
            kind: 'replacement', key, order: 0,
        } }));
    }
    return actions;
}

/**
 * Mint `count` creature tokens of a `types: ['creature'], isToken: true` template
 * onto `controllerId`'s battlefield — MTG's token machinery, folded onto the
 * shared `mintTokens` spine (dsls/shared.ts), the single owner of the
 * goldens-sensitive `token_<templateId>_<controllerId>_<base>` id scheme. All
 * `count` ids come from ONE seq read with local offsets. Tokens are owned by
 * their creator; the token SBA removes any token that leaves the battlefield.
 *
 * COLLISION-PROOFING (spec §4.1a): a REFLEXIVE-TRIGGER mint (a trigger handle
 * that returns this directly) MUST pass `opts.uniq = index` — its firing ordinal
 * — so two sibling mints of the same token template in one settle batch (two
 * different source cards off one event; one card firing several times) cannot
 * collide. The spine appends `uniq` beyond the base scheme, so lone mints
 * (ability/spell resolution, ETB replacement — a fresh seq per dispatch) omit it
 * and keep the exact historical id.
 */
export function mintCreatureTokens(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    templateId: string,
    controllerId: string,
    count: number = 1,
    opts: {
        overrides?: Record<string, unknown>;
        /** Counter values applied AFTER the entry reset — "enters tapped and
         *  attacking" tokens (Adeline). Keys/values land via
         *  MODIFY_ENTITY_COUNTER, so the reset can't clobber them. */
        enterCounters?: Record<string, number | boolean | string>;
        /** Sibling-mint disambiguator (spec §4.1a). A reflexive-trigger mint
         *  passes its firing `index`; lone mints omit it (bare id scheme). */
        uniq?: string | number;
        /** For enterCounters.attacking mints whose effect SPECIFIES the aim
         *  ("attacking that player or a planeswalker they control" — Adeline,
         *  myriad): the objective pick is restricted to this player + their
         *  planeswalkers. Omit for unspecified effects (wide CR 508.4a set). */
        aimSpec?: { player: string };
    } = {}
): GameAction[] {
    const template = getMtgDsl().cards![templateId]!;
    // Elspeth, Storm Slayer: token creation under a doubler's control is
    // doubled (per doubler — two Elspeths quadruple). Consulted HERE because
    // mintCreatureTokens is the token chokepoint.
    const doublers = (state.fields.battlefield[controllerId] || []).filter(c =>
        getCardBehavior(getMtgDsl(), c).doublesTokens === true && c.counters?.abilitiesLost !== true).length;
    count = count * Math.pow(2, doublers);
    // An "enters tapped and ATTACKING" token picks its objective when a
    // non-player one exists (CR 508.4a) — the attacker_objective choice,
    // posted from THE token chokepoint so every attacking-token card
    // (Adeline, future mints, doubled copies included) inherits it.
    const entersAttacking = opts.enterCounters?.attacking === true;
    const aimPlayer = opts.aimSpec?.player ?? state.players.find(p => p !== controllerId);
    const hasObjective = entersAttacking && (
        (aimPlayer ? (state.fields.battlefield[aimPlayer] ?? []) : []).some(c =>
            getCardBehavior(getMtgDsl(), c).types.includes('planeswalker'))
        // Battles join the universe only for UNSPECIFIED aims.
        || (opts.aimSpec === undefined && (state.fields.battlefield[controllerId] ?? []).some(c =>
            getCardBehavior(getMtgDsl(), c).types.includes('battle'))));
    return mintTokens(state, templateId, controllerId, count, (id) => {
        const actions: GameAction[] = [placeEntity({
            entity: {
                id, entityId: templateId, name: template.name, types: template.types,
                isToken: true, owner: controllerId,
                // Printed-value overrides (offspring's 1/1 copy): the stat
                // calculators read the instance's own base first.
                ...(opts.overrides ?? {}),
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: 'battlefield', toPlayerId: controllerId,
        })];
        actions.push(...enterBattlefield(state, { id, entityId: templateId }, controllerId, { placed: true }));
        for (const [key, value] of Object.entries(opts.enterCounters ?? {})) {
            actions.push(modifyEntityCounter({ entityId: id, counterKey: key, operation: 'set', value }));
        }
        if (hasObjective) {
            actions.push(...postChoice(state, 'attacker_objective', controllerId,
                { token: id, ...(opts.aimSpec ? { player: opts.aimSpec.player } : {}) }, id));
        }
        return actions;
    }, opts.uniq !== undefined ? { uniq: opts.uniq } : {});
}

/**
 * Mint a token that's a COPY of `source` (CR 707.2 copiable values). The token
 * takes the source's TEMPLATE (`entityId`), so it inherits every printed
 * characteristic and ability automatically via enterBattlefield; instance-level
 * copiable overrides (a source that is itself a copy, or carries printed-value
 * overrides — Kiki's shape) ride along. Counters (+1/+1, damage) are NOT copied.
 * `extraOverrides` layer on top ("except it's an artifact / has haste").
 */
export function mintTokenCopyOf(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    source: MtgCardInstance,
    controllerId: string,
    extraOverrides: Record<string, unknown> = {}
): GameAction[] {
    const overrides: Record<string, unknown> = {};
    for (const key of ['power', 'toughness', 'subtypes', 'name', 'colors'] as const) {
        const own = (source as unknown as Record<string, unknown>)[key];
        if (own !== undefined) overrides[key] = own;
    }
    return mintCreatureTokens(state, source.entityId, controllerId, 1, { overrides: { ...overrides, ...extraOverrides } });
}

/**
 * Amass Orcs N (CR 701.47, scoped to Orcs): put N +1/+1 counters on an Army
 * you control, creating a 0/0 black Orc Army token first if you control none.
 */
export function amassOrcs(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    controllerId: string,
    n: number
): GameAction[] {
    const army = (state.fields.battlefield[controllerId] || []).find(c =>
        (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Army'));
    if (army) {
        return [modifyEntityCounter({ entityId: army.id, counterKey: 'plus1', operation: 'add', value: n })];
    }
    return mintCreatureTokens(state, 'orc_army_token', controllerId, 1, { enterCounters: { plus1: n } });
}

/**
 * Mint a token that enters ATTACHED to a creature (Monster Role). Unlike
 * creature tokens it carries no combat counters — just the attachment — and
 * its printed abilities register on entry (the aura modifier that buffs its
 * host). Detachment/uniqueness lifecycles are SBAs in onStateSettled.
 */
export function mintAttachedToken(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    templateId: string,
    controllerId: string,
    attachedTo: string
): GameAction[] {
    const template = getMtgDsl().cards![templateId]!;
    const { base: seq, bump } = mintFromSeq(state);
    const id = `token_${templateId}_${controllerId}_${seq}`;
    return [
        placeEntity({
            entity: {
                id, entityId: templateId, name: template.name, types: template.types,
                isToken: true, owner: controllerId,
                counters: { attachedTo, attachedSeq: seq },
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: 'battlefield', toPlayerId: controllerId,
        }),
        bump,
        ...registerPrintedAbilities(id, templateId),
    ];
}

/**
 * Mint an EMBLEM for `controllerId` from the `emblem`-typed template `templateId`
 * ("You get an emblem with …" — planeswalker ultimates). Emblems are untargetable
 * command-zone pseudo-entities whose printed abilities register on entry. THE
 * emblem-minting chokepoint — every planeswalker that grants one uses this
 * instead of hand-rolling the mint + place + `registerPrintedAbilities` block.
 * Deterministic id `${templateId}_${controllerId}_${seq}`; the name is read from
 * the template so it never drifts from the card def.
 */
export function mintEmblem(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    controllerId: string,
    templateId: string
): GameAction[] {
    const template = getMtgDsl().cards![templateId]!;
    const { base: seq, bump } = mintFromSeq(state);
    const id = `${templateId}_${controllerId}_${seq}`;
    const entity = { id, entityId: templateId, name: template.name, types: ['emblem'], owner: controllerId } as { id: string; entityId: string } & Record<string, unknown>;
    return [
        bump,
        placeEntity({ entity, toField: 'command', toPlayerId: controllerId }),
        ...registerPrintedAbilities(id, templateId),
    ];
}

/**
 * The PROWESS package — trigger (controller casts a noncreature spell), the
 * mint-only stack ability, and the +1/+1-until-end-of-turn buff — promoted to
 * a factory on its second client (Monastery Swiftspear, Emberheart
 * Challenger). `cardId` anchors the buff's sourceTemplateId so the sweep and
 * cleanup find the behavior on the right card.
 */
export function prowessKit(cardId: string): {
    trigger: NonNullable<MtgCardDef['triggers']>[string];
    ability: MtgAbilityDef;
    modifier: NonNullable<MtgCardDef['modifiers']>[string];
} {
    return {
        trigger: {
            on: 'SPELL_CAST',
            isExpired: expireSourceNotOnBattlefield,
            handle: (state, self, action, index) => {
                const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                if (!controller || action.playerId !== controller) return [];
                const castId = action.payload?.cardId as string | undefined;
                const castLoc = castId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, castId) : null;
                if (!castLoc) return [];
                if (getCardBehavior(getMtgDsl(), castLoc.entity as MtgCardInstance).types.includes('creature')) return [];
                return mintAbilityOnStack(state, abilityTemplateId(self.entityId, 'prowess'), self.id, controller, [], index);
            },
        },
        ability: {
            activated: false,
            resolveEffect: (state, instance) => {
                const sourceId = instance.counters?.source as string | undefined;
                if (!sourceId || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, sourceId)) return [];
                return registerModifier(state, { key: 'prowess_buff', sourceTemplateId: cardId, sourceInstanceId: sourceId, targetId: sourceId });
            },
        },
        modifier: {
            calculatePower: (base) => base + 1,
            calculateToughness: (base) => base + 1,
            untilEndOfTurn: true,
        },
    };
}
export const swiftspearProwess = prowessKit('monastery_swiftspear');
export const monkProwess = prowessKit('monk_token');
export const emberheartProwess = prowessKit('emberheart_challenger');

/**
 * APNAP trigger ordering (CR 101.4 / 603.3b): the Active Player's
 * simultaneous triggered abilities go on the stack FIRST, then the Non-Active
 * Player's — so the NAP's resolve first (LIFO). Within one player's group of
 * two or more, THAT PLAYER chooses the stacking order — a pending choice
 * (`order_triggers`) whose params carry each firing's already-computed actions
 * as JSON (handles ran at fire time, preserving look-back state; only the
 * ENQUEUE is deferred). Chained: the choice's continuation emits the remaining
 * players' steps, posting further ordering choices as needed.
 */
/**
 * THE STACK-BY-DEFAULT CHOKEPOINT (CR 603.3). A triggered ability goes on the
 * stack — so every one gets a priority/response window. A firing whose handle
 * already produced a respondable stack object (it minted its own ability:
 * prowess, Blood Artist, the targeted riders — a `PLACE_ENTITY` to `stack`)
 * passes through unchanged. A DIRECT-effect firing (a life poke, damage, draw,
 * token, a posted choice — no stack mint) is WRAPPED into a generic
 * `deferred_trigger` stack object carrying its already-computed actions, which
 * replay when it resolves. This is the ONE place the model flips from
 * apply-inside-settle to on-the-stack; no per-trigger flag, no card edits.
 * Replacement effects (enters-with-counters, shocklands) are never `triggers:`,
 * so they're structurally excluded. `uniq` disambiguates sibling mints (spec §4.1a).
 */
/**
 * The wrap-vs-passthrough classification, stated as an explicit invariant
 * rather than left to inference. A trigger handle produces one of two things:
 *   • a RESPONDABLE STACK OBJECT — it called `mintAbilityOnStack` /
 *     `mintSpellCopiesOnStack`, whose ONLY effect is a `PLACE_ENTITY` onto the
 *     `stack` field. This is the sole path by which anything reaches `stack`
 *     (spells go via CAST_SPELL, not a trigger handle) — so a stack placement
 *     in a firing's actions is a reliable, exclusive signal that the trigger
 *     already made itself respondable. Pass it through untouched.
 *   • DIRECT EFFECTS — counter pokes, damage, draws, token/graveyard/exile/hand
 *     moves, or a `postChoice` (which targets `pending_choices`, NEVER `stack`).
 *     These are the CR 603.3 gap: wrap them so they resolve off the stack.
 * The check is on a concrete, exclusive field (`toField === 'stack'`), not a
 * heuristic — no direct-effect action ever targets `stack`.
 */
function firingMintsOwnStackObject(firing: import('@cardinal/engine/dsls/shared.js').TriggerFiring): boolean {
    return firing.actions.some(a => a.type === 'PLACE_ENTITY'
        && (a.payload as { toField?: string } | undefined)?.toField === 'stack');
}

function wrapFiringForStack(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    firing: import('@cardinal/engine/dsls/shared.js').TriggerFiring,
    uniq: number,
): GameAction[] {
    // Own-minted firings already carry their own ability identity; a DEFERRED
    // wrap is generic ('Triggered ability'), so carry the trigger's key and its
    // authored label onto the stack object — the order-triggers prompt uses them
    // to name WHICH trigger this is. Presentation-only counters (no rule reads
    // them). key is always available; label is optional (authored per trigger).
    if (firingMintsOwnStackObject(firing)) return firing.actions;
    const key = firing.effect.key;
    const label = getMtgDsl().cards?.[firing.effect.sourceTemplateId]?.triggers?.[key]?.label;
    return mintAbilityOnStack(state, 'deferred_trigger', firing.effect.sourceInstanceId,
        firing.controllerId!, [], `dt${uniq}`, {
            deferredActions: JSON.stringify(firing.actions),
            ...(key !== undefined ? { triggerKey: key } : {}),
            ...(label !== undefined ? { triggerLabel: label } : {}),
        });
}

export function apnapTriggerActions(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    firings: import('@cardinal/engine/dsls/shared.js').TriggerFiring[]
): GameAction[] {
    if (firings.length === 0) return [];
    const ap = state.turnState.activePlayerId!;
    const order = [ap, ...state.players.filter(p => p !== ap)];
    // Wrap each controller'd firing onto the stack up front (stable `uniq` = its
    // index among all firings), so the APNAP grouping just references them.
    const wrapped = new Map<number, GameAction[]>();
    firings.forEach((f, i) => { if (f.controllerId !== null) wrapped.set(i, wrapFiringForStack(state, f, i)); });
    const steps: ApnapStep[] = order
        .map(controller => ({
            controller,
            groups: firings.map((f, i) => ({ f, i }))
                .filter(({ f }) => f.controllerId === controller)
                .map(({ i }) => wrapped.get(i)!),
        }))
        .filter(s => s.groups.length > 0);
    // Stray (global-zone-sourced) firings enqueue immediately — OUTSIDE the
    // APNAP ordering. No such source exists today (all trigger sources live in
    // per-player zones); if one appears, give it a controller instead.
    const stray = firings.filter(f => f.controllerId === null).flatMap(f => f.actions);
    return [...emitTriggerSteps(state, steps), ...stray];
}

/** MTG's binding of the shared APNAP ordering: post `order_triggers` via the MTG
 *  dsl; no finalize step (MTG doesn't re-open a response window on minting).
 *
 *  CONVENTION (the deferred-primitives trap): a group replays RAW engine actions
 *  after the choice resolves, with no guard-fizzle net — a primitive referencing an
 *  entity a sibling removed will THROW. Trigger handles that mint must stay defensive
 *  (re-check findEntity inside the minted ability's resolve, as prowess/drain do). */
export const mtgApnapPolicy: ApnapTriggerPolicy = {
    postOrderChoice: (state, chooser, groups, rest) =>
        postChoice(state as GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, 'order_triggers', chooser, {
            groups: JSON.stringify(groups),
            rest: JSON.stringify(rest),
        }, chooser),
};

/** Thin MTG-bound wrapper over the shared APNAP emitter (kept for apnapTriggerActions
 *  and the barrel re-exports). */
export function emitTriggerSteps(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    steps: ApnapStep[]
): GameAction[] {
    return emitApnapTriggerSteps(state, steps, mtgApnapPolicy);
}

/** Is this battlefield entity a creature or planeswalker (the "damageable
 *  permanent" set)? */
export function battlefieldTargetType(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    id: string
): 'creature' | 'planeswalker' | 'battle' | null {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
    if (!loc || loc.fieldName !== 'battlefield') return null;
    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
    if (isCreatureNow(state, loc.entity as MtgCardInstance)) return 'creature';
    if (b.types.includes('planeswalker')) return 'planeswalker';
    return b.types.includes('battle') ? 'battle' : null;
}

/** validateAnswer helper: is `t` a legal "any target" (CR 115.4) — a player, or
 *  a creature/planeswalker on the battlefield? THE shared answer for the inline
 *  "deal N damage to any target" choices (Chandra's emblem, She-Hulk, Minsc &
 *  Boo). NOT a bare `fieldName === 'battlefield'` check — that wrongly accepts a
 *  land/artifact/enchantment. (Battles have no in-pool clients.) */
export function anyTargetAnswer(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    t: unknown
): boolean {
    return typeof t === 'string'
        && (state.players.includes(t) || battlefieldTargetType(state, t) !== null);
}

/** validateTargets: "any target" — a player, creature, or planeswalker. */
export const targetCreatureOrPlayer: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
    if (targets.length !== 1) return 'This spell requires exactly one target.';
    const t = targets[0]!;
    if (state.players.includes(t)) return true;
    if (battlefieldTargetType(state, t) !== null) return true;
    return `'${t}' is not a legal target.`;
};

/** validateTargets: "target creature or planeswalker" — NO players
 *  (Obliterating Bolt's true targeting, at last). */
export const targetCreatureOrPlaneswalker: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
    if (targets.length !== 1) return 'This spell requires exactly one target creature or planeswalker.';
    if (battlefieldTargetType(state, targets[0]!) === null) {
        return `'${targets[0]}' is not a creature or planeswalker on the battlefield.`;
    }
    return true;
};

/** resolveEffect: deal `amount` damage to the target through the semantic
 *  damage pipeline (DAMAGE_TARGET → DAMAGE_DEALT — the event "whenever … is
 *  dealt damage" triggers observe; Screaming Nemesis forced the promotion). */
export const damageAnyTarget = (amount: number): NonNullable<MtgCardDef['resolveEffect']> =>
    (_state, instance, _controller, targets) => [
        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount, sourceId: instance.id } },
    ];

/** Maximum hand size (CR 402.2); the cleanup step's discard choice enforces it. */
export const MAX_HAND_SIZE = 7;

/**
 * validateTargets FACTORY: exactly one target creature, optionally scoped by
 * controller and/or subtypes. `describe` is the noun phrase for error text
 * ("a creature you control", "a Mouse you control") — kept explicit so error
 * messages stay exact. Replaced nine hand-rolled clones.
 */
export function targetCreature(
    describe: string,
    opts: { controller?: 'self' | 'opponent'; subtypes?: string[] } = {}
): NonNullable<MtgCardDef['validateTargets']> {
    return (state, targets, casterId) => {
        if (targets.length !== 1) return `This spell requires exactly one target: ${describe}.`;
        const t = targets[0]!;
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
        if (loc && loc.fieldName === 'battlefield') {
            if (isCreatureNow(state, loc.entity as MtgCardInstance)
                && (opts.controller !== 'self' || loc.playerId === casterId)
                && (opts.controller !== 'opponent' || loc.playerId !== casterId)
                && (!opts.subtypes || currentSubtypes(state, loc.entity as MtgCardInstance).some(s => opts.subtypes!.includes(s)))) {
                return true;
            }
        }
        return `'${t}' is not ${describe}.`;
    };
}

/** The addModifier + seq-bump idiom, centralized: register ONE modifier effect
 *  targeting `targetId` (until-end-of-turn-ness and hooks live on the source
 *  card's `modifiers[key]` entry, as always). Replaced six clones. */
export function registerModifier(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    opts: {
        key: string; sourceTemplateId: string; sourceInstanceId: string;
        /** Omit for an aura-style modifier whose beneficiaries are selected
         *  live by the behavior's matchTarget (Toxic Deluge hits every
         *  creature). */
        targetId?: string;
        /** Per-instance parameters (Effect.counters — an X magnitude). */
        counters?: Record<string, number | boolean | string>;
        /** REQUIRED disambiguator when SIBLING firings register the same key on
         *  the same target off one snapshot (two Noble Hierarchs' exalted on one
         *  lone attacker → both compute `exalted_boost_<target>_<seq>` and
         *  collide at ADD_EFFECT). A reflexive-trigger caller passes its firing
         *  `index`; a lone caller omits it and keeps the historical id (spec
         *  §4.1a, the `mintTokens` uniq convention). */
        uniq?: string | number;
    }
): GameAction[] {
    const { base: seq, bump } = mintFromSeq(state);
    const suffix = opts.uniq !== undefined ? `_${opts.uniq}` : '';
    return [
        addModifier({
            modifier: {
                instanceId: `${opts.key}_${opts.targetId ?? 'all'}_${seq}${suffix}`,
                sourceInstanceId: opts.sourceInstanceId,
                sourceTemplateId: opts.sourceTemplateId,
                modifierKey: opts.key,
                layer: 0,
                ...(opts.targetId !== undefined ? { targetId: opts.targetId } : {}),
                // grantSeq = the row's layer-6 timestamp (CR 613.7) — newer
                // grants beat older losses/removals in hasKeyword's fold.
                counters: { grantSeq: seq, ...(opts.counters ?? {}) },
            },
        }),
        bump,
    ];
}

// ─── Library search & selection (the Wave 3 tutor machinery) ─────────────────
//
// THE TUTOR PATTERN (designed with the user, 2026-07-04): searches are
// per-card INLINE choices (behavior key-addressed via the choice template id
// — no stringly-typed filter registry); structurally identical searches share
// ONE parameterized template (`fetch_land_search` — 12 fetchlands, one
// validateAnswer reading typed params from counters). Every quality-
// restricted search carries a decline arm ({cardId: null} — CR 701.19 "fail
// to find" AND the totality law in one); an UNRESTRICTED search may decline
// only when the library is empty (CR 701.19b). The searcher sees the library
// through an owner-only reveal while the choice is pending; resolution
// conceals and shuffles (seeded SHUFFLE_FIELD). Clients never interpret
// filters — enumerateAnswers hands them the legal ids.

/** Mana value (CMC) of a definition — generic + one per colored/phyrexian
 *  pip; X counts 0 anywhere but the stack (CR 202.3). */
export function manaValue(behavior: MtgCardDef): number {
    const p = parseCost(behavior.manaCost ?? '');
    return p.generic + p.colored.length + (p.phyrexian?.length ?? 0) + (p.hybrid?.length ?? 0);
}

/** Reveal `playerId`'s whole library to THEM and post a search choice —
 *  the searcher must see what they're picking from (Sleight of Hand's
 *  reveal-to-self, zone-sized). */
/** Search convention (batch 10 B): callers put `source: <searching card id>`
 *  in `params` — the client's picker header resolves it to the card face
 *  (fetchland / tutor / cycled card). An ability caller passes its own
 *  `counters.source` (the pseudo id is removed before the choice renders). */
export function postLibrarySearch(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    choiceTemplate: string,
    chooserId: string,
    params: Record<string, number | boolean | string>,
    uniq: string | number
): GameAction[] {
    return [
        revealEntity({
            field: 'deck', fieldPlayerId: chooserId, index: 0,
            amount: (state.fields.deck[chooserId] || []).length, toPlayers: [chooserId],
        }),
        // The semantic search event (Wan Shi Tong, Librarian's "whenever an
        // opponent searches their library"). One per search, at THE chokepoint.
        { type: 'LIBRARY_SEARCHED', payload: { playerId: chooserId } },
        ...postChoice(state, choiceTemplate, chooserId, params, uniq),
    ];
}

/**
 * Standard search-resolution actions: optionally reveal + deliver the found
 * card, then conceal the library and shuffle it (the searcher saw the order,
 * so the order must die). `cardId: null` = declined / failed to find — still
 * conceals and shuffles.
 */
export function searchResolutionActions(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    chooserId: string,
    cardId: string | null,
    dest: {
        toField: 'hand' | 'battlefield' | 'graveyard' | 'deckTop';
        /** Battlefield destination only: arrive tapped. */
        tapped?: boolean;
        /** "Reveal it": a public reveal delta, retracted immediately after
         *  delivery (the journal shows it; the state keeps hand privacy). */
        revealToAll?: boolean;
    }
): GameAction[] {
    const actions: GameAction[] = [];
    const deck = state.fields.deck[chooserId] || [];
    const found = cardId ? deck.find(c => c.id === cardId) : undefined;

    if (found) {
        if (dest.revealToAll) actions.push(revealEntity({ entityIds: [found.id], toPlayers: 'all' }));
        if (dest.toField === 'battlefield') {
            actions.push(...enterBattlefield(state, found, chooserId));
            if (dest.tapped) {
                actions.push(modifyEntityCounter({ entityId: found.id, counterKey: 'tapped', operation: 'set', value: true }));
            }
        } else if (dest.toField !== 'deckTop') {
            actions.push(moveEntity({ entityId: found.id, toField: dest.toField, toPlayerId: chooserId }));
        }
        if (dest.revealToAll) actions.push(concealEntity({ entityIds: [found.id] }));
    }

    // Conceal everything the searcher saw (except a to-top card — knowing the
    // top is the point), then shuffle. A deckTop delivery happens AFTER the
    // shuffle: "shuffle, then put that card on top".
    const concealIds = deck.map(c => c.id).filter(id => !(dest.toField === 'deckTop' && id === cardId));
    if (concealIds.length > 0) actions.push(concealEntity({ entityIds: concealIds }));
    actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId }));
    if (found && dest.toField === 'deckTop') {
        actions.push(moveEntity({ entityId: found.id, toField: 'deck', toPlayerId: chooserId, index: 0 }));
    }
    return actions;
}

/** validateAnswer factory for search choices: `{cardId: <id in your library
 *  matching `filter`>}` or `{cardId: null}` (decline — always legal for a
 *  quality-restricted search; only on an empty library otherwise). */
export function validateSearchAnswer(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    chooserId: string,
    answer: unknown,
    filter: { restricted: boolean; matches: (behavior: MtgCardDef) => boolean }
): true | string {
    const cardId = (answer as { cardId?: unknown })?.cardId;
    if (cardId === null || cardId === undefined) {
        if (filter.restricted) return true; // fail to find (CR 701.19)
        return (state.fields.deck[chooserId] || []).length === 0
            ? true : 'This search has no restriction — you must find a card while your library has cards.';
    }
    if (typeof cardId !== 'string') return 'Answer must be { cardId: <card id> } or { cardId: null }.';
    const card = (state.fields.deck[chooserId] || []).find(c => c.id === cardId);
    if (!card) return `'${cardId}' is not in your library.`;
    if (!filter.matches(getCardBehavior(getMtgDsl(), card))) return `'${card.name}' does not match the search.`;
    return true;
}

/** enumerateAnswers counterpart of {@link validateSearchAnswer}: one
 *  `{cardId}` per matching library card, plus the decline arm `{cardId: null}`
 *  exactly when it is legal (restricted search, or an emptied library). */
export function enumerateSearchAnswers(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    chooserId: string,
    filter: { restricted: boolean; matches: (behavior: MtgCardDef) => boolean }
): unknown[] {
    const deck = state.fields.deck[chooserId] || [];
    const answers: unknown[] = deck
        .filter(c => filter.matches(getCardBehavior(getMtgDsl(), c)))
        .map(c => ({ cardId: c.id }));
    if (filter.restricted || deck.length === 0) answers.push({ cardId: null });
    return answers;
}

/** Enumerator for a pure yes/no choice: both arms of `{[key]: boolean}`.
 *  Over-produces freely — SUBMIT_CHOICE's guard (validateAnswer) filters the
 *  unaffordable arm (a shockland you can't pay 2 life for). */
export function booleanAnswers(key: string): NonNullable<MtgChoiceDef['enumerateAnswers']> {
    return () => [{ [key]: true }, { [key]: false }];
}

/** Enumerate the C(|ids|, k) distinct-k-combinations of `ids` in lexicographic
 *  INDEX order — the "choose K distinct ids from a zone" answer space the
 *  generic candidate soup can't brew (it emits only single-id / null variants,
 *  never an id-ARRAY, so an array-answer choice is offered ZERO legal answers
 *  and a seat-only client hard-stalls). Returns bare id-arrays (NOT wrapped in
 *  an answer object) so each caller keys them under its own answer key. Bounded:
 *  the lexicographic-first `cap` combinations — any legal offer unsticks the
 *  consumer and validateAnswer stays the authority. k===0 yields the single
 *  empty selection `[[]]`; an out-of-range k yields nothing. This is the shared
 *  core of every discard/keep/sacrifice/tap/take enumerator (cleanup_discard is
 *  the reference client). */
export function enumerateIdCombinations(ids: readonly string[], k: number, cap = 50): string[][] {
    if (!Number.isInteger(k) || k < 0 || k > ids.length) return [];
    if (k === 0) return [[]];
    const out: string[][] = [];
    const combo: number[] = [];
    const build = (start: number): boolean => {
        if (combo.length === k) { out.push(combo.map(i => ids[i]!)); return out.length < cap; }
        for (let i = start; i <= ids.length - (k - combo.length); i++) {
            combo.push(i);
            const keepGoing = build(i + 1);
            combo.pop();
            if (!keepGoing) return false;
        }
        return true;
    };
    build(0);
    return out;
}

/** Range form of {@link enumerateIdCombinations}: every distinct subset of
 *  `ids` whose size is in [min, max] (clamped to |ids|), smallest first, capped
 *  at `cap` TOTAL. The "choose UP TO / ANY NUMBER" answer space (the empty
 *  selection is included when min===0, satisfying the totality law for an
 *  optional pick). */
export function enumerateIdSubsets(ids: readonly string[], min: number, max: number, cap = 50): string[][] {
    const out: string[][] = [];
    const hi = Math.min(max, ids.length);
    for (let k = Math.max(0, min); k <= hi; k++) {
        for (const combo of enumerateIdCombinations(ids, k, cap - out.length)) {
            out.push(combo);
            if (out.length >= cap) return out;
        }
    }
    return out;
}

/** Both answer hooks for a search choice from ONE filter thunk (the filter may
 *  read typed params off the pending choice — fetch_land_search's subtypes,
 *  the zenith's X), so the legality predicate is never written twice. */
export function searchAnswerHooks(
    filterOf: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        choice: MtgCardInstance,
        chooserId: string
    ) => { restricted: boolean; matches: (behavior: MtgCardDef) => boolean }
): {
    validateAnswer: NonNullable<MtgChoiceDef['validateAnswer']>;
    enumerateAnswers: NonNullable<MtgChoiceDef['enumerateAnswers']>;
    answerShape: NonNullable<MtgChoiceDef['answerShape']>;
} {
    return {
        validateAnswer: (state, choice, answer, chooserId) =>
            validateSearchAnswer(state, chooserId, answer, filterOf(state, choice, chooserId)),
        enumerateAnswers: (state, choice, chooserId) =>
            enumerateSearchAnswers(state, chooserId, filterOf(state, choice, chooserId)),
        // The declared 'find' shape (protocol v2): searches are a first-class
        // UI pattern (whole revealed pool, one pick or fail). The client keys
        // its search widget on THIS, not on the raw `cardId` answer key; the
        // answer-key distinctness lint reserves `cardId` for this kind.
        answerShape: { kind: 'find', key: 'cardId', pool: 'deck', enumerable: true },
    };
}

/** Emit a scry-N: reveal the top N to the scryer and post the card's 'scry'
 *  inline choice (built with {@link scryChoiceDef}). */
export function scryActions(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    cardId: string,
    controllerId: string,
    n: number,
    uniq: string | number
): GameAction[] {
    const actual = Math.min(n, (state.fields.deck[controllerId] || []).length);
    if (actual === 0) return scryChoiceFollowup(cardId, controllerId);
    return [
        revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: actual, toPlayers: [controllerId] }),
        ...postChoice(state, choiceTemplateId(cardId, 'scry'), controllerId, { n: actual }, uniq),
    ];
}

/** The post-scry rider (today: "then draw N"). Split out so an empty-library
 *  scry can still deliver it. */
function scryChoiceFollowup(cardId: string, controllerId: string): GameAction[] {
    const followup = SCRY_FOLLOWUPS[cardId];
    return followup ? followup(controllerId) : [];
}
const SCRY_FOLLOWUPS: Record<string, (controllerId: string) => GameAction[]> = {};

/** Build a card's inline scry choice: answer `{toTop: [ids in order, first on
 *  top], toBottom: [ids]}` partitioning the revealed top N. `thenDraw` draws
 *  after the rearrange (Preordain). */
export function scryChoiceDef(n: number, opts: { thenDraw?: number; cardId?: string } = {}): MtgChoiceDef {
    if (opts.cardId && opts.thenDraw) {
        SCRY_FOLLOWUPS[opts.cardId] = (pid) => [{ type: 'DRAW_CARD', payload: { playerId: pid, ...(opts.thenDraw! > 1 ? { count: opts.thenDraw } : {}) } }];
    }
    return {
        name: `Scry ${n}: keep some on top (in order), bottom the rest`,
        validateAnswer: (state, choice, answer, chooserId) => {
            const a = answer as { toTop?: unknown; toBottom?: unknown };
            // The posted instance carries the ACTUAL window (empty-library
            // clamp); fall back to the declared n so validate/enumerate agree
            // on a bare instance (the totality lint's synthetic state).
            const actual = (choice.counters?.n as number | undefined) ?? n;
            const top = (state.fields.deck[chooserId] || []).slice(0, actual).map(c => c.id);
            const toTop = Array.isArray(a.toTop) ? a.toTop as string[] : null;
            const toBottom = Array.isArray(a.toBottom) ? a.toBottom as string[] : null;
            if (!toTop || !toBottom
                || [...toTop, ...toBottom].sort().join() !== [...top].sort().join()) {
                return `Answer must be { toTop: [...], toBottom: [...] } — a partition of the top ${actual} card ids.`;
            }
            return true;
        },
        enumerateAnswers: (state, choice, chooserId) => {
            const actual = (choice.counters?.n as number | undefined) ?? n;
            const top = (state.fields.deck[chooserId] || []).slice(0, actual).map(c => c.id);
            if (top.length === 0) return [{ toTop: [], toBottom: [] }];
            if (top.length === 1) return [{ toTop: top, toBottom: [] }, { toTop: [], toBottom: top }];
            // Window of 2: every partition, both keep-orders — the full answer
            // space stays tiny (larger scries author their own enumerators).
            const [a, b] = top as [string, string];
            return [
                { toTop: [a, b], toBottom: [] }, { toTop: [b, a], toBottom: [] },
                { toTop: [a], toBottom: [b] }, { toTop: [b], toBottom: [a] },
                { toTop: [], toBottom: [a, b] },
            ];
        },
        resolveChoice: (state, choice, answer, chooserId) => {
            const a = answer as { toTop: string[]; toBottom: string[] };
            const actions: GameAction[] = [
                // Bottoms first (append), then tops reversed so toTop[0] ends topmost.
                ...a.toBottom.map(id => moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId })),
                ...a.toTop.slice().reverse().map(id => moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId, index: 0 })),
            ];
            // Retract the scry-time reveal — BOTH bins stay on the (private)
            // library, so an un-concealed reveal there is a standing leak (the
            // scryer would keep seeing their own library top forever).
            const seen = [...a.toTop, ...a.toBottom];
            if (seen.length) actions.push(concealEntity({ entityIds: seen }));
            if (opts.thenDraw) {
                actions.push({ type: 'DRAW_CARD', payload: { playerId: chooserId, ...(opts.thenDraw > 1 ? { count: opts.thenDraw } : {}) } });
            }
            return actions;
        },
    };
}

/** Blanket "cast/play from your graveyard this turn" permission (Yawgmoth's
 *  Will): a player-anchored kind:'permission' effect row. */
export function graveyardCastPermission(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string
): boolean {
    return (state.effects ?? []).some(e =>
        e.kind === 'permission' && e.key === 'cast_from_graveyard' && e.targetId === playerId);
}

/** How many lands `pid` may play this turn: 1, plus each `extraLandDrops`
 *  grant on a permanent they control, or Infinity if any grants
 *  `unlimitedLandDrops` (Fastbond). Silenced permanents (`abilitiesLost`)
 *  don't count — the same scan discipline as mintCreatureTokens' doublers. */
export function landDropAllowance(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string
): number {
    let allowance = 1;
    for (const c of state.fields.battlefield[playerId] || []) {
        if (c.counters?.abilitiesLost === true) continue;
        const b = getCardBehavior(getMtgDsl(), c);
        if (b.unlimitedLandDrops) return Infinity;
        if (b.extraLandDrops) allowance += b.extraLandDrops;
    }
    return allowance;
}

/** Does `pid` control a permanent granting "you may play lands from your
 *  graveyard" (Icetill Explorer, Mole Man)? */
export function canPlayLandsFromGraveyard(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string
): boolean {
    return (state.fields.battlefield[playerId] || []).some(c =>
        c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).playLandsFromGraveyard === true);
}

/** The controlled permanent whose `graveyardRecast` names `method` and whose
 *  once-per-turn latch (`activations_<method>`) is still available this turn
 *  (your turn only), or null. GENERIC over Lurrus of the Dream-Den ('dreamden',
 *  MV≤2), Serra Paragon ('paragon', MV≤3) and any future card carrying the flag
 *  — reads `graveyardRecast`, never an entityId. SHARED by the spell recast (the
 *  cast method) and Serra's land play (PLAY_LAND's `viaParagon` branch): both
 *  spend the SAME `activations_<method>` latch on the recaster, auto-reset each
 *  turn by the `activations_` cleanup. Replaces the old entityId-keyed
 *  `availableParagon`. */
export function availableGraveyardRecast(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    method: string
): MtgCardInstance | null {
    if (playerId !== state.turnState.activePlayerId) return null;
    return (state.fields.battlefield[playerId] || []).find(c =>
        c.counters?.abilitiesLost !== true
        && getCardBehavior(getMtgDsl(), c).graveyardRecast?.method === method
        && ((c.counters?.[`activations_${method}`] as number | undefined) ?? 0) < 1) ?? null;
}

/** Every controlled permanent whose `graveyardRecast` latch is still available
 *  this turn (your turn only) — drives graveyardCastMethods' enumeration (each
 *  offers its own method + MV cap). Empty off-turn. */
export function availableGraveyardRecasters(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string
): MtgCardInstance[] {
    if (playerId !== state.turnState.activePlayerId) return [];
    return (state.fields.battlefield[playerId] || []).filter(c => {
        if (c.counters?.abilitiesLost === true) return false;
        const gr = getCardBehavior(getMtgDsl(), c).graveyardRecast;
        return gr !== undefined && ((c.counters?.[`activations_${gr.method}`] as number | undefined) ?? 0) < 1;
    });
}

/** The controlled permanent whose `graveyardRecast` ALSO grants playing a LAND
 *  from the graveyard (`playLand`) with an available latch this turn, or null —
 *  PLAY_LAND's graveyard-recast branch (Serra Paragon shares its latch with the
 *  spell recast). */
export function availableGraveyardLandRecaster(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string
): MtgCardInstance | null {
    if (playerId !== state.turnState.activePlayerId) return null;
    return (state.fields.battlefield[playerId] || []).find(c => {
        if (c.counters?.abilitiesLost === true) return false;
        const gr = getCardBehavior(getMtgDsl(), c).graveyardRecast;
        return gr?.playLand === true && ((c.counters?.[`activations_${gr.method}`] as number | undefined) ?? 0) < 1;
    }) ?? null;
}

/** Does `pid` control a live permanent whose `graveyardRecast` names `method`?
 *  The normal-cost branch of computeCastCost for a graveyard recast (Lurrus
 *  'dreamden' / Serra 'paragon' pay the printed cost; latch/zone/MV legality
 *  are locateCastableCard's). */
export function controlsGraveyardRecastMethod(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    method: string
): boolean {
    return (state.fields.battlefield[playerId] || []).some(c =>
        c.counters?.abilitiesLost !== true
        && getCardBehavior(getMtgDsl(), c).graveyardRecast?.method === method);
}

/** The cost mode of a controlled live `castFromLibraryTop` permanent using
 *  `method` (Bolas's Citadel 'citadel' → 'life'), or undefined — prices the
 *  top-of-library cast in computeCastCost (life equal to mana value). */
export function libraryTopCostMode(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    method: string
): 'life' | undefined {
    for (const c of state.fields.battlefield[playerId] || []) {
        if (c.counters?.abilitiesLost === true) continue;
        const flag = getCardBehavior(getMtgDsl(), c).castFromLibraryTop;
        if (flag?.method === method) return flag.costMode;
    }
    return undefined;
}

/** Does `pid` control a live permanent granting "cast/play from the top of your
 *  library" (Bolas's Citadel)? The zone permission for CAST_SPELL's library-top
 *  method (pass `method`) and PLAY_LAND's deck-top land branch (omit `method`).
 *  Reads `castFromLibraryTop`, never an entityId. */
export function controlsLibraryTopCaster(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    method?: string
): boolean {
    return (state.fields.battlefield[playerId] || []).some(c => {
        if (c.counters?.abilitiesLost === true) return false;
        const flag = getCardBehavior(getMtgDsl(), c).castFromLibraryTop;
        return method === undefined ? flag !== undefined : flag?.method === method;
    });
}

/** Is a granted-cast stamp on this instance live this turn? (Snapcaster's
 *  flashback grant, Dauthi's free play, the madness window — the impulse
 *  pattern generalized.) */
export function grantedCastActive(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    card: MtgCardInstance
): boolean {
    const grantTurn = card.counters?.grantedCastTurn as number | undefined;
    if (grantTurn === undefined) return false;
    // A one-shot window (madness, rebound, Snapcaster) is live only ON its
    // stamped turn. A PERSISTENT grant (plot/foretell/warp — "cast it on a
    // LATER turn") stays live from its turn onward: grantedCastTurn is the
    // earliest castable turn (the exile turn + 1), a floor rather than an
    // exact match.
    const turnOk = card.counters?.grantedCastPersistent === true
        ? state.turnState.turnNumber >= grantTurn
        : state.turnState.turnNumber === grantTurn;
    return turnOk
        && (card.counters?.grantedCastCost !== undefined || card.counters?.grantedCastMethod !== undefined);
}

/** Stamp a PERSISTENT "cast this from exile on a later turn for `cost`" grant —
 *  the shared back-end of plot/foretell/warp (CR 702.143/702.164/warp). The
 *  card must already be in the beneficiary's exile; `fromTurn` is the earliest
 *  turn it may be cast (the exile turn + 1, so "a later turn"). The recast runs
 *  through the ordinary `granted` method (computeCastCost reads grantedCastCost;
 *  locateCastableCard's exile branch honors the persistent grant). */
export function stampDeferredCast(
    cardId: string,
    cost: string,
    fromTurn: number
): GameAction[] {
    return [
        modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastCost', operation: 'set', value: cost }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastMethod', operation: 'set', value: 'granted' }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastPersistent', operation: 'set', value: true }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastTurn', operation: 'set', value: fromTurn }),
    ];
}

/** THE granted-cast-of-a-chosen-card trio — the third sibling of `impulseExile`
 *  and `stampDeferredCast`. Stamps a card (in exile, a graveyard, or being
 *  discarded) so its owner/controller may cast it THIS turn (`turn`) for `cost`
 *  via the 'granted' method (Emry, Malcolm's chorus, Etali, Shelldock Isle).
 *  Unlike `stampDeferredCast` this is single-turn (no `grantedCastPersistent`);
 *  callers that also grant an impulse permission (Etali, Shelldock) append their
 *  own `impulsePlayableBy` stamp after this. `cost` is the printed cost when
 *  "you still pay its costs" (Emry) or '0' for a free cast. */
export function stampGrantedCast(
    cardId: string,
    cost: string,
    turn: number
): GameAction[] {
    return [
        modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastCost', operation: 'set', value: cost }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastMethod', operation: 'set', value: 'granted' }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastTurn', operation: 'set', value: turn }),
    ];
}

/** CR 726: flip every daybound/nightbound battlefield permanent to match
 *  the new day/night state. Called from the untap-step evaluation and from
 *  nothing else — transforms are turn-based actions, not card effects. */
export function dayNightSweep(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    to: 'day' | 'night'
): GameAction[] {
    const actions: GameAction[] = [];
    for (const pid of state.players) {
        for (const perm of state.fields.battlefield[pid] || []) {
            const b = getCardBehavior(getMtgDsl(), perm);
            if (to === 'night' && b.daybound) actions.push(...transformTo(state, perm.id, b.daybound.night));
            if (to === 'day' && b.nightbound) actions.push(...transformTo(state, perm.id, b.nightbound.day));
        }
    }
    return actions;
}

/** THE during-resolution free-cast (CR 601.3e-adjacent — cascade, Etali,
 *  Emergent Ultimatum, miracle's cousin): stamp the {0} grant + the one-shot
 *  castWindow and CAST the exiled card IMMEDIATELY (payload.window bypasses
 *  priority inside the freeze; the guard still checks zone/targets/
 *  prohibitions). STRICT: there is no lingering impulse permission — decline
 *  and the card is dead in exile. `targets`/`x` ride the emitted cast. */
export function windowCastActions(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    casterId: string,
    cardId: string,
    opts: { targets?: string[]; x?: number } = {}
): GameAction[] {
    return [
        ...stampGrantedCast(cardId, '0', state.turnState.turnNumber),
        modifyEntityCounter({ entityId: cardId, counterKey: 'impulsePlayableBy', operation: 'set', value: casterId }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'castWindow', operation: 'set', value: state.turnState.turnNumber }),
        { type: 'CAST_SPELL', playerId: casterId, payload: {
            cardId, method: 'granted', window: true,
            targets: opts.targets ?? [],
            ...(opts.x !== undefined ? { x: opts.x } : {}),
        } },
    ];
}

/** Enumerate the legal `{ card, targets? }` answers for window-casting one of
 *  `cardIds` (all sitting in exile): every castable shape the guard would
 *  accept — untargeted cards as a bare pick, targeted ones one shape per
 *  legal target (multi-target arity composes client-side, mirroring
 *  enumCastShapes). X costs are cast with X=0 (CR 107.3b: no cost paid). */
export function enumerateWindowCasts(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    casterId: string,
    cardIds: readonly string[]
): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    for (const id of cardIds) {
        const card = state.players.flatMap(p => state.fields.exile[p] || []).find(c => c.id === id);
        if (!card) continue;
        const b = getCardBehavior(getMtgDsl(), card);
        if (!b.validateCast) continue; // lands can't be cast
        if (b.validateTargets) {
            for (const pid2 of state.players) {
                for (const perm of state.fields.battlefield[pid2] || []) {
                    if (b.validateTargets(state, [perm.id], casterId, { id }) === true
                        && targetingRestrictionError(state, [perm.id], casterId, cardColors(b), b.types) === null) {
                        out.push({ card: id, targets: [perm.id] });
                    }
                }
                if (b.validateTargets(state, [pid2], casterId, { id }) === true) {
                    out.push({ card: id, targets: [pid2] });
                }
            }
            for (const sp of state.fields.stack) {
                if (b.validateTargets(state, [sp.id], casterId, { id }) === true) {
                    out.push({ card: id, targets: [sp.id] });
                }
            }
        } else {
            out.push({ card: id });
        }
    }
    return out;
}

/** WARP (a card cast from hand for its cheaper warp cost is exiled at the next
 *  end step, then castable from exile on a later turn at its PRINTED cost). The
 *  shape mirrors dash's end-step return, but exiles + stamps the deferred-cast
 *  grant instead of bouncing to hand. A warp card sets `alternateCosts.warp`
 *  and spreads these two triggers into its `triggers`. */
export function warpKit(cardId: string): {
    warped: NonNullable<MtgCardDef['triggers']>[string];
    warp_exile: NonNullable<MtgCardDef['triggers']>[string];
} {
    return {
        warped: {
            on: 'PERMANENT_ENTERED',
            isExpired: expireSourceNotOnBattlefield,
            handle: (state, self, action, _index) => {
                if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                if (chosenMethod(self as MtgCardInstance) !== 'warp') return [];
                const { base: seq, bump } = mintFromSeq(state);
                return [
                    bump,
                    // A one-shot end-step row (the dash-return shape).
                    addEffect({ effect: {
                        instanceId: `warp_exile_${self.id}_${seq}`,
                        sourceInstanceId: self.id, sourceTemplateId: cardId,
                        kind: 'trigger', key: 'warp_exile', order: 0,
                    } }),
                ];
            },
        },
        warp_exile: {
            on: 'END_STEP_BEGAN',
            dynamicOnly: true,
            handle: (state, self, _action, _index) => {
                const row = (state.effects ?? []).find(e => e.key === 'warp_exile' && e.sourceInstanceId === self.id);
                if (!row) return [];
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                const owner = ((self as MtgCardInstance).owner as string | undefined) ?? loc?.playerId;
                const printedCost = getBehaviorByTemplateId(getMtgDsl(), self.entityId).manaCost ?? '';
                return [
                    removeEffect({ instanceId: row.instanceId }),
                    ...(loc && loc.fieldName === 'battlefield' && owner
                        ? [
                            moveEntity({ entityId: self.id, toField: 'exile', toPlayerId: owner }),
                            ...stampDeferredCast(self.id, printedCost, state.turnState.turnNumber + 1),
                        ]
                        : []),
                ];
            },
        },
    };
}

/** Exile `cardId` (from wherever it currently is) face-up and stamp the impulse
 *  permission: `controllerId` may play it THIS turn (Ragavan/Robber pattern,
 *  cross-owner). Reused by the discard/impulse cluster (Inti, Laelia, Tersa,
 *  Black Widow). The caller supplies the card id; the move targets
 *  `controllerId`'s exile so the impulse locator finds it. */
export function impulseExile(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    cardId: string,
    controllerId: string
): GameAction[] {
    return [
        modifyEntityCounter({ entityId: cardId, counterKey: 'impulsePlayableBy', operation: 'set', value: controllerId }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
        moveEntity({ entityId: cardId, toField: 'exile', toPlayerId: controllerId }),
    ];
}

/** Build a `GENERATE_RANDOM.then` (or any queued follow-up) that trampolines
 *  through `CARD_CONTINUATION` into the card's own `continuations[key]` — so a
 *  roll follow-up lives ON the card def, not the core action registry. Because
 *  the engine dispatches `then` by ACTION TYPE and every queued type must be
 *  registered, this ONE generic action is the seam that lets card-specific roll
 *  follow-ups stay off the registry. `params` ride the payload verbatim; the
 *  engine injects the roll at `_random` (RANDOM_RESULT_KEY). See
 *  `MtgCardDef.continuations`. Reference: Crabomination's `exile`. */
export function cardContinuation(
    templateId: string,
    key: string,
    params: Record<string, unknown> = {}
): GameAction {
    return { type: 'CARD_CONTINUATION', payload: { templateId, key, ...params } };
}

/** Madness (def-data replacement — printed, self-only, so it needs no effect
 *  row): a DISCARD_CARD of a madness card becomes exile + the window choice.
 *  Called by the DSL's replaceAction after the registry declines. */
export function madnessReplacement(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    action: GameAction
): { actions: GameAction[]; effectId?: string } | null {
    if (action.type !== 'DISCARD_CARD') return null;
    const { playerId, cardId } = (action.payload ?? {}) as { playerId?: string; cardId?: string };
    if (!playerId || !cardId) return null;
    const card = (state.fields.hand[playerId] || []).find(c => c.id === cardId);
    if (!card || !getCardBehavior(getMtgDsl(), card).madness) return null;
    return {
        actions: [
            moveEntity({ entityId: cardId, toField: 'exile', toPlayerId: (card.owner as string | undefined) ?? playerId }),
            // The grant + one-shot window stamp land NOW: the window choice's
            // answer IS the full cast announcement (CR 702.35a — the cast
            // happens as the window resolves, not at some later priority).
            modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastMethod', operation: 'set', value: 'madness' }),
            modifyEntityCounter({ entityId: cardId, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
            modifyEntityCounter({ entityId: cardId, counterKey: 'castWindow', operation: 'set', value: state.turnState.turnNumber }),
            ...postChoice(state, 'madness_window', playerId, { card: cardId }, cardId),
        ],
    };
}

/**
 * Mint `count` TOKEN COPIES of a spell onto the stack, directly above where
 * the stack currently ends (they resolve before anything beneath — CR
 * 707.10a-ish). Copies inherit the original's cast-time counters (targets,
 * controller-overridden, options, x, method) but NOT its zone provenance
 * (fromZone / stackDestination / castWindow) — a copied flashback spell must
 * not re-copy or mis-route (copies cease when they leave the stack: the
 * token SBA). Returns the minted ids so callers can pose per-copy
 * retargeting choices (Jaya's emblem, Sevinne's Reclamation).
 */
export function mintSpellCopiesOnStack(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    original: MtgCardInstance,
    controllerId: string,
    count: number,
    uniq: string | number,
    opts: {
        /** Written over the inherited counters — a caster minting copies of a
         *  spell whose stamps have NOT landed yet (storm mints inside the
         *  CAST execute) supplies controller/targets from the payload. */
        counterOverrides?: Record<string, number | boolean | string>;
    } = {}
): { actions: GameAction[]; ids: string[] } {
    const { base, bump } = mintFromSeq(state, count);
    const { fromZone, stackDestination, castWindow, ...rest } = (original.counters ?? {}) as Record<string, unknown>;
    void fromZone; void stackDestination; void castWindow;
    const actions: GameAction[] = [bump];
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
        const id = `copy_${original.entityId}_${controllerId}_${base + i}_u${uniq}`;
        ids.push(id);
        actions.push(placeEntity({
            entity: {
                id, entityId: original.entityId, name: original.name, types: original.types,
                isToken: true, owner: controllerId,
                counters: { ...rest, controller: controllerId, ...(opts.counterOverrides ?? {}) },
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: 'stack',
        }));
    }
    return { actions, ids };
}

/**
 * Claim the crown (the monarch mechanic): sets the global `monarch` counter
 * and emits MONARCH_CHANGED (Palace Jailer's release watches it). No-op if
 * the player already wears it. The monarch draws at their own end step
 * (end.onEnter) and loses the crown to combat damage (the crown_steal
 * dynamic trigger registered here, once, player-anchored).
 */
export function becomeMonarch(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string
): GameAction[] {
    // Just the crown + the marker. The crown-steal RULE is a standing row
    // seeded at game construction (mtgCrownStealRow), not lazily wired here —
    // that lazy ADD_EFFECT was the batch hazard (Forth Eorlingas fires this
    // once per connecting attacker; two simultaneous crownings each re-added the
    // fixed-id row and the second threw). With the row pre-seeded, a batch just
    // re-sets the same counter and re-emits the (harmless) marker; no throw.
    if (state.counters.monarch === playerId) return [];
    return [
        modifyCounter({ counterId: 'monarch', operation: 'set', value: playerId }),
        { type: 'MONARCH_CHANGED', payload: { playerId, previous: state.counters.monarch } },
    ];
}

/** The standing crown-steal rule (CR 720.5): combat damage to the MONARCH hands
 *  the crown to the dealer's controller. Seeded ONCE at game construction (both
 *  the real onSetup and the test builders) so `becomeMonarch` never lazily
 *  ADD_EFFECTs it — that lazy add, with its fixed instanceId, was what threw
 *  under simultaneous crownings. Player-anchored (`alwaysLiveAnchors` keeps it
 *  from the sweep); inert until someone is monarch, since the handle only fires
 *  on damage to `state.counters.monarch` (empty by default). The anchor player
 *  is arbitrary — the handle ignores its own source and reads the dealer. */
export function mtgCrownStealRow(anchorPlayerId: string): Effect {
    return {
        instanceId: 'crown_steal_row',
        sourceInstanceId: anchorPlayerId,
        sourceTemplateId: 'palace_jailer',
        kind: 'trigger', key: 'crown_steal', order: 0,
    };
}

/**
 * Pay a mana cost RIGHT NOW under CR 601.2g-h semantics (mana abilities may
 * be activated during payment): returns the tap + pool-spend actions, or
 * null if no plan exists. The mid-resolution payment counterpart of the
 * CAST/ACTIVATE guards' plan discipline (Chain Lightning's copy ransom,
 * Spell Stutter's {2}).
 */
export function planAndPay(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    cost: string,
    opts: { excludeSourceId?: string } = {}
): GameAction[] | null {
    const plan = planManaPayment(state, playerId, cost, opts);
    if (plan === null) return null;
    let pool = state.counters.floating_mana[playerId] ?? '';
    const actions: GameAction[] = [];
    for (const tap of plan.taps) {
        actions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
        pool += tap.produces;
    }
    actions.push(modifyCounter({ counterId: 'floating_mana', playerId, operation: 'set', value: payMana(pool, cost)! }));
    return actions;
}

/** Devotion to a color (CR 700.5): colored pips of that color (phyrexian
 *  included) among the mana costs of permanents you control. */
export function devotionTo(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    color: string
): number {
    let n = 0;
    for (const perm of state.fields.battlefield[playerId] || []) {
        const cost = parseCost(getCardBehavior(getMtgDsl(), perm).manaCost ?? '');
        n += cost.colored.filter(c => c === color).length;
        n += (cost.phyrexian ?? []).filter(c => c === color).length;
    }
    return n;
}

/** Distinct card types across graveyards (the goyf/delirium count). */
export function cardTypeCountInGraveyards(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    players: string[]
): number {
    return new Set(players.flatMap(p => (state.fields.graveyard[p] || [])
        .flatMap(c => getCardBehavior(getMtgDsl(), c).types))).size;
}

/** "Put [creature] onto the battlefield. It gains haste. Sacrifice it at the
 *  beginning of the next end step." — Sneak Attack / Through the Breach. */
export function putWithHasteAndDoom(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    card: MtgCardInstance,
    controllerId: string,
    doomTemplateId: string
): GameAction[] {
    const { base: seq, bump } = mintFromSeq(state, 2);
    return [
        bump,
        ...enterBattlefield(state, card, controllerId),
        addModifier({ modifier: {
            instanceId: `rush_${card.id}_${seq}`,
            sourceInstanceId: card.id, sourceTemplateId: doomTemplateId,
            modifierKey: 'rush_haste', layer: 0, targetId: card.id,
        } }),
        addTrigger({ trigger: {
            instanceId: `doom_${card.id}_${seq + 1}`,
            sourceInstanceId: card.id, sourceTemplateId: doomTemplateId,
            triggerKey: 'doom', order: 0,
        } }),
    ];
}

/** validateTargets: "target creature card in a graveyard" — ANY player's
 *  graveyard (Animate Dead / Necromancy; the Reanimate/Recurring-Nightmare
 *  shape, factored out for the reanimation-aura pair). */
export function targetCreatureCardInGraveyard(): NonNullable<MtgCardDef['validateTargets']> {
    return (state, targets) => {
        if (targets.length !== 1) return 'Requires exactly one target creature card in a graveyard.';
        for (const p of state.players) {
            const card = (state.fields.graveyard[p] || []).find(c => c.id === targets[0]);
            if (card) {
                return getCardBehavior(getMtgDsl(), card).types.includes('creature')
                    ? true : `'${card.name}' is not a creature card.`;
            }
        }
        return `'${targets[0]}' is not in a graveyard.`;
    };
}

/** Reanimation-aura resolveEffect body (Animate Dead / Necromancy): put the
 *  target creature card from its graveyard onto the battlefield under
 *  `controllerId`, then attach the Aura (`auraId`) to it — set `attachedTo`
 *  plus a fresh `attachedSeq` (layer-6 timestamp). Runs at resolveEffect,
 *  BEFORE the enchantment's own enterBattlefield terminal, so the Aura enters
 *  with its host already named and its aura modifier (Animate Dead's −1/−0)
 *  binds on entry. The leaves-the-battlefield sacrifice is the def-data
 *  `sacrificeHostOnLeave` flag, handled at the LEFT_BATTLEFIELD chokepoint. */
export function reanimateAndAttach(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    auraId: string,
    controllerId: string,
    targetId: string
): GameAction[] {
    let card: MtgCardInstance | undefined;
    for (const p of state.players) {
        const c = (state.fields.graveyard[p] || []).find(x => x.id === targetId);
        if (c) { card = c; break; }
    }
    if (!card) return [];
    const { base: seq, bump } = mintFromSeq(state);
    return [
        ...enterBattlefield(state, card, controllerId),
        bump,
        modifyEntityCounter({ entityId: auraId, counterKey: 'attachedTo', operation: 'set', value: card.id }),
        modifyEntityCounter({ entityId: auraId, counterKey: 'attachedSeq', operation: 'set', value: seq }),
    ];
}

/**
 * Transform `cloneId` into a copy of `target` (Phantasmal Image / Phyrexian
 * Metamorph entering as a copy): the shell instance is REPLACED wholesale —
 * same id and owner, the copied card's template id (behavior follows
 * entityId), the target's own printed-value overrides if it carries any (a
 * 1/1 copy token) — then re-enters through the chokepoint so the COPIED
 * card's printed abilities register and its ETB triggers fire (CR: a clone
 * enters as the copy; our shell's pre-copy entry event is the documented
 * two-step). The shell's own effect rows are consumed first, or its
 * copy-choice trigger would fire again on the re-entry event.
 */
export function becomeCopyOf(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    cloneId: string,
    target: MtgCardInstance,
    controllerId: string,
    // "…except its name is X, it's a P/T of these types in addition to its
    // others" (Superior Spider-Man's Mind Swap): keepName overrides the copied
    // name; power/toughness force printed P/T; addSubtypes UNIONS extra
    // subtypes onto the copy. Absent ⇒ a plain full copy (Phantasmal Image).
    opts: { keepName?: string; power?: number; toughness?: number; addSubtypes?: string[] } = {}
): GameAction[] {
    const cloneLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cloneId);
    if (!cloneLoc) return [];
    const clone = cloneLoc.entity as MtgCardInstance;
    const targetBehavior = getCardBehavior(getMtgDsl(), target);
    const overrides: Record<string, unknown> = {};
    for (const key of ['power', 'toughness', 'subtypes'] as const) {
        const own = (target as unknown as Record<string, unknown>)[key];
        if (own !== undefined && own !== (targetBehavior as unknown as Record<string, unknown>)[key]) overrides[key] = own;
    }
    if (opts.power !== undefined) overrides.power = opts.power;
    if (opts.toughness !== undefined) overrides.toughness = opts.toughness;
    if (opts.addSubtypes) {
        const base = (overrides.subtypes as string[] | undefined) ?? targetBehavior.subtypes ?? [];
        overrides.subtypes = [...base, ...opts.addSubtypes.filter(t => !base.includes(t))];
    }
    // Retain the ORIGINAL printed identity so the client can show the copy's
    // base-card layer (dogfood #7): becomeCopyOf overwrites entityId with the
    // copied card, which would otherwise erase "this is Superior Spider-Man".
    // Preserve the earliest identity across re-copies (a copy of a copy).
    const printedEntityId = (clone.counters?.copyOf as string | undefined) ?? clone.entityId;
    return [
        ...(state.effects ?? [])
            .filter(e => e.sourceInstanceId === cloneId)
            .map(e => removeEffect({ instanceId: e.instanceId })),
        removeEntity({ entityId: cloneId }),
        placeEntity({
            entity: {
                id: cloneId, entityId: target.entityId, name: opts.keepName ?? target.name,
                types: targetBehavior.types,
                ...(clone.owner !== undefined ? { owner: clone.owner } : {}),
                ...((target as MtgCardInstance).isToken === true ? { isToken: true } : {}),
                ...overrides,
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: 'battlefield', toPlayerId: controllerId,
        }),
        modifyEntityCounter({ entityId: cloneId, counterKey: 'copyOf', operation: 'set', value: printedEntityId }),
        ...enterBattlefield(state, { id: cloneId, entityId: target.entityId }, controllerId, { placed: true }),
    ];
}

/** Gain control of a battlefield permanent: in this engine control IS the
 *  battlefield partition, so theft is a move — plus fresh summoning sickness
 *  for the new controller (CR 302.6). Owner rides the instance, so bounces
 *  and deaths still route home. */
export function gainControl(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    permId: string,
    newController: string
): GameAction[] {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, permId);
    if (!loc || loc.fieldName !== 'battlefield' || loc.playerId === newController) return [];
    return [
        moveEntity({ entityId: permId, toField: 'battlefield', toPlayerId: newController }),
        modifyEntityCounter({ entityId: permId, counterKey: 'summoningSickness', operation: 'set', value: true }),
    ];
}

/**
 * TRANSFORM `id` into `newTemplateId` (double-faced cards). Same OBJECT:
 * counters (damage, +1/+1, tapped) persist, no entry event fires (CR 712.8)
 * — unlike a clone's re-entry. Old face's effect rows are de-registered, the
 * new face's printed abilities register, and a semantic TRANSFORMED event is
 * emitted for "when this transforms" triggers. Works in any zone (an MDFC
 * back-face land transforms in hand before being played).
 */
export function transformTo(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    id: string,
    newTemplateId: string,
    opts: {
        /** Counters merged over the snapshot's — a SIBLING modifyEntityCounter
         *  in the same batch would be clobbered by this placeEntity's stale
         *  snapshot read (Thespian's Stage's retainedAbilityFrom stamp). */
        extraCounters?: Record<string, number | boolean | string>;
    } = {}
): GameAction[] {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
    if (!loc) return [];
    const inst = loc.entity as MtgCardInstance;
    const behavior = getBehaviorByTemplateId(getMtgDsl(), newTemplateId);
    const zoneField = loc.fieldName as keyof MtgFields & string;
    return [
        ...(state.effects ?? [])
            .filter(e => e.sourceInstanceId === id)
            .map(e => removeEffect({ instanceId: e.instanceId })),
        removeEntity({ entityId: id }),
        placeEntity({
            entity: {
                id, entityId: newTemplateId, name: behavior.name, types: behavior.types,
                ...(inst.owner !== undefined ? { owner: inst.owner } : {}),
                ...(inst.isToken === true ? { isToken: true } : {}),
                ...(inst.counters !== undefined || opts.extraCounters !== undefined
                    ? { counters: { ...(inst.counters ?? {}), ...(opts.extraCounters ?? {}) } } : {}),
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: zoneField, ...(loc.playerId != null ? { toPlayerId: loc.playerId } : {}),
        }),
        ...(zoneField === 'battlefield' ? registerPrintedAbilities(id, newTemplateId) : []),
        // A transformed-in planeswalker face initializes loyalty (Jace VP's
        // in-place flip path; the exile-and-return path gets it from
        // enterBattlefield instead).
        ...(zoneField === 'battlefield' && behavior.types.includes('planeswalker')
            ? [modifyEntityCounter({ entityId: id, counterKey: 'loyalty', operation: 'set', value: behavior.loyalty ?? 0 })]
            : []),
        { type: 'TRANSFORMED', payload: { entityId: id, into: newTemplateId } },
    ];
}

/** "Exile ~, then return it transformed" (Fable III, Jace VP, Tamiyo): a NEW
 *  object — full battlefield re-entry with the back face's ETBs. */
export function exileAndReturnTransformed(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    id: string,
    newTemplateId: string,
    controllerId: string
): GameAction[] {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
    if (!loc || loc.fieldName !== 'battlefield') return [];
    const inst = loc.entity as MtgCardInstance;
    const behavior = getBehaviorByTemplateId(getMtgDsl(), newTemplateId);
    return [
        ...(state.effects ?? [])
            .filter(e => e.sourceInstanceId === id)
            .map(e => removeEffect({ instanceId: e.instanceId })),
        removeEntity({ entityId: id }),
        placeEntity({
            entity: {
                id, entityId: newTemplateId, name: behavior.name, types: behavior.types,
                ...(inst.owner !== undefined ? { owner: inst.owner } : {}),
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: 'battlefield', toPlayerId: controllerId,
        }),
        ...enterBattlefield(state, { id, entityId: newTemplateId }, controllerId, { placed: true }),
        { type: 'TRANSFORMED', payload: { entityId: id, into: newTemplateId } },
    ];
}

/**
 * Saga trigger factory: register on the def as `saga_progress`. Lore starts
 * at 1 on entry (chapter I fires); each of the controller's first main
 * phases (MAIN1_BEGAN) adds one and fires the next chapter; after the final
 * chapter the saga sacrifices — or exiles-and-returns transformed
 * (`transformInto`). Chapter handles receive (state, self, index).
 */
export function sagaTriggers(opts: {
    chapters: Record<number, (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, self: MtgCardInstance, index: number) => GameAction[]>;
    finalChapter: number;
    transformInto?: string;
}): NonNullable<MtgCardDef['triggers']> {
    const fireChapter = (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        self: MtgCardInstance, lore: number, index: number
    ): GameAction[] => {
        const actions = opts.chapters[lore]?.(state, self, index) ?? [];
        if (lore >= opts.finalChapter) {
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!;
            if (opts.transformInto) {
                actions.push(...exileAndReturnTransformed(state, self.id, opts.transformInto, loc.playerId!));
            } else {
                actions.push(moveEntity({ entityId: self.id, toField: 'graveyard', toPlayerId: (self.owner as string | undefined) ?? loc.playerId! }));
            }
        }
        return actions;
    };
    return {
        saga_enter: {
            on: 'PERMANENT_ENTERED',
            isExpired: expireSourceNotOnBattlefield,
            handle: (state, self, action, index) => {
                if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                return [
                    modifyEntityCounter({ entityId: self.id, counterKey: 'lore', operation: 'set', value: 1 }),
                    ...fireChapter(state, self, 1, index),
                ];
            },
        },
        saga_progress: {
            on: 'MAIN1_BEGAN',
            isExpired: expireSourceNotOnBattlefield,
            handle: (state, self, action, index) => {
                const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                if (!controller || action.payload?.playerId !== controller) return [];
                const lore = ((self.counters?.lore as number | undefined) ?? 0) + 1;
                if (lore > opts.finalChapter) return [];
                return [
                    modifyEntityCounter({ entityId: self.id, counterKey: 'lore', operation: 'add', value: 1 }),
                    ...fireChapter(state, self, lore, index),
                ];
            },
        },
    };
}

/** Any battlefield permanent's prohibitCast veto against this announcement
 *  (rule-changing statics — Teferi TR, Jennifer Walters). */
export function castProhibitionError(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    casterId: string,
    card: MtgCardInstance
): string | null {
    for (const p of state.players) {
        for (const perm of state.fields.battlefield[p] || []) {
            if (perm.counters?.abilitiesLost === true) continue;
            const veto = getCardBehavior(getMtgDsl(), perm).prohibitCast?.(state, casterId, card);
            if (veto) return veto;
        }
    }
    return null;
}

/** THE forced-sacrifice mode law (shared by sheoldreds_edict's pick and
 *  invoke_despair's sequential arms). Fail CLOSED: every mode names an
 *  explicit permanent class — an unrecognized mode REJECTS rather than
 *  accepting any permanent (the old `return true` default let Liliana's
 *  edict sacrifice a LAND). Any new forceSacrifice mode is added here. */
export function sacrificeModeError(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    perm: MtgCardInstance,
    mode: string
): true | string {
    const b = getCardBehavior(getMtgDsl(), perm);
    const isCreature = b.types.includes('creature');
    switch (mode) {
        case 'nontoken': return isCreature && perm.isToken !== true ? true : `'${perm.name}' is not a nontoken creature.`;
        case 'token': return isCreature && perm.isToken === true ? true : `'${perm.name}' is not a creature token.`;
        case 'nontoken_or_token': return isCreature ? true : `'${perm.name}' is not a creature.`;
        case 'planeswalker': return b.types.includes('planeswalker') ? true : `'${perm.name}' is not a planeswalker.`;
        case 'enchantment': return b.types.includes('enchantment') ? true : `'${perm.name}' is not an enchantment.`;
        default: return `Unknown sacrifice mode '${mode}'.`;
    }
}

/** The ACTIVATE_ABILITY mirror of {@link castProhibitionError}: scan every
 *  battlefield for a `prohibitActivate` static (Grand Abolisher) and return
 *  its veto, or null. abilitiesLost-gated like every printed static. */
export function activateProhibitionError(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    actorId: string,
    source: MtgCardInstance
): string | null {
    for (const p of state.players) {
        for (const perm of state.fields.battlefield[p] || []) {
            if (perm.counters?.abilitiesLost === true) continue;
            const veto = getCardBehavior(getMtgDsl(), perm).prohibitActivate?.(state, actorId, source);
            if (veto) return veto;
        }
    }
    return null;
}

// ─── Replacement-effect registry ──────────────────────────────────────────────
//
// `kind: 'replacement'` behaviors, keyed by `Effect.key`, dispatched generically
// by the DSL's `replaceAction` hook via the shared `resolveReplacements` — the
// same architecture Hearthstone's Divine Shield established (see
// docs/patterns.md §2). A new replacement effect is one entry here plus an
// addEffect at the granting moment — never a conditional in an executor or SBA.

/** Grant "if it would die this turn, exile it instead" (Obliterating Bolt's
 *  rider) to `targetId`. Lifetime: the liveness sweep drops it when the
 *  target leaves the battlefield; the cleanup step drops leftovers when the
 *  turn ends ("this turn"); the replacement removes itself when it fires. */
export function exileOnDeathEffect(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    source: { instanceId: string; templateId: string },
    targetId: string,
    // Optional life-gain rider (Serra Paragon: "exile it and you gain 2 life"),
    // paid by the replacement at the moment it fires.
    gainLifeRider?: { player: string; amount: number }
): GameAction[] {
    const { base: seq, bump } = mintFromSeq(state);
    return [
        addEffect({ effect: {
            instanceId: `exile_on_death_${targetId}_${seq}`,
            sourceInstanceId: source.instanceId,
            sourceTemplateId: source.templateId,
            kind: 'replacement',
            key: 'exile_on_death',
            order: 0,
            targetId,
            counters: {
                untilEndOfTurn: true,
                ...(gainLifeRider ? { gainLifeFor: gainLifeRider.player, gainLifeAmount: gainLifeRider.amount } : {}),
            },
        } }),
        bump,
    ];
}

export const MTG_REPLACEMENTS: Record<string, ReplacementBehavior<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>> = {
    // Quantum Riddler: "As long as you have one or fewer cards in hand, if you
    // would draw one or more cards, you draw that many cards plus one instead."
    // A once-per-DRAW-EVENT +1: it fires on the FRESH head of a draw (never on
    // an internal chain continuation, which DRAW_CARD marks), rewriting count →
    // count+1 and marking the rewrite so it isn't re-applied. Source-anchored
    // (def `replacements`), and only the controller's own draws, gated on the
    // pre-draw hand size (≤1).
    quantum_draw: {
        replace: (state, action, effect) => {
            if (action.type !== 'DRAW_CARD' || action.payload?.continuation === true) return null;
            const drawer = action.payload?.playerId as string | undefined;
            const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!drawer || !srcLoc || srcLoc.fieldName !== 'battlefield' || drawer !== srcLoc.playerId) return null;
            if ((state.fields.hand[drawer] || []).length > 1) return null; // "one or fewer cards in hand"
            const count = (action.payload?.count as number | undefined) ?? 1;
            return [{ ...action, payload: { ...action.payload, count: count + 1, continuation: true } }];
        },
    },
    // Soul-Scar Mage: "if a source you control would deal NONCOMBAT damage to
    // a creature an opponent controls, put that many -1/-1 counters on that
    // creature instead" — a source-anchored (def `replacements`) rewrite of
    // DAMAGE_TARGET into a negative-plus1 add (infect's counter idiom), marked
    // `witherBranded` to break the loop. The damaging source's controller is
    // read via findEntity (a resolved spell has already moved to its owner's
    // graveyard, whose playerId is that owner — the caster, for every spell in
    // the pool).
    soul_scar_wither: {
        replace: (state, action, effect) => {
            if (action.type !== 'DAMAGE_TARGET') return null;
            const p = action.payload as { targetId?: string; amount?: number; sourceId?: string; combat?: boolean; witherBranded?: boolean };
            if (p.combat === true || p.witherBranded === true || typeof p.amount !== 'number' || p.amount <= 0) return null;
            const mageLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!mageLoc || mageLoc.fieldName !== 'battlefield') return null;
            const damager = p.sourceId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.sourceId) : null;
            if (!damager) return null;
            // "A source YOU control": battlefield/graveyard sources carry their
            // controller/owner as the zone's playerId; a spell still ON THE
            // STACK carries it as the `controller` counter (CAST_SPELL stamps it).
            const damagerController = damager.fieldName === 'stack'
                ? (damager.entity.counters?.controller as string | undefined)
                : damager.playerId;
            if (damagerController !== mageLoc.playerId) return null;
            const victim = p.targetId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.targetId) : null;
            if (!victim || victim.fieldName !== 'battlefield' || victim.playerId === mageLoc.playerId
                || !isCreatureNow(state, victim.entity as MtgCardInstance)) return null;
            return [{ type: 'MODIFY_ENTITY_COUNTER', payload: {
                entityId: p.targetId, counterKey: 'plus1', operation: 'add', value: -p.amount, witherBranded: true,
            } } as GameAction];
        },
    },
    // Michelangelo: "if one or more +1/+1 counters would be put on a creature
    // YOU control, that many plus one are put on it instead." A source-anchored
    // (def `replacements`) rewrite of a plus1 ADD onto a creature the source's
    // controller controls — value → value+1, marked `mutantBumped` to break the
    // loop (the quantum_draw shape). Michelangelo is Legendary (one per player),
    // so at most one applicable source per event — the single marker suffices.
    mutant_might: {
        replace: (state, action, effect) => {
            if (action.type !== 'MODIFY_ENTITY_COUNTER') return null;
            const p = action.payload as { entityId?: string; counterKey?: string; operation?: string; value?: unknown; mutantBumped?: boolean };
            if (p.counterKey !== 'plus1' || p.operation !== 'add' || typeof p.value !== 'number' || p.value <= 0 || p.mutantBumped === true) return null;
            const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!srcLoc || srcLoc.fieldName !== 'battlefield' || !p.entityId) return null;
            const tLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
            if (!tLoc || tLoc.fieldName !== 'battlefield' || tLoc.playerId !== srcLoc.playerId
                || !isCreatureNow(state, tLoc.entity as MtgCardInstance)) return null;
            return [{ ...action, payload: { ...p, value: p.value + 1, mutantBumped: true } }];
        },
    },
    // Yawgmoth's Will: "if a card would be put into YOUR graveyard from
    // anywhere this turn, exile it instead" — a PLAYER-anchored row
    // (targetId = the player; alwaysLiveAnchors keeps it from the sweep;
    // cleanup expires it by counters.untilEndOfTurn). Intercepting
    // MOVE_ENTITY covers every graveyard-bound path: discards, deaths,
    // countered spells, resolution terminals — they all execute a move.
    // Rest in Peace: "If a card or token would be put into a graveyard from
    // anywhere, exile it instead" — STANDING, all players, source-anchored
    // (def `replacements`; the liveness sweep retires it when RIP leaves).
    // ONE rewrite suffices: every graveyard arrival funnels through
    // MOVE_ENTITY toField:'graveyard' (CREATURE_DIED's execute included).
    rest_in_peace_lockdown: {
        replace: (state, action, effect) => {
            if (action.type !== 'MOVE_ENTITY') return null;
            const payload = action.payload as { entityId?: string; toField?: string } | undefined;
            if (!payload || payload.toField !== 'graveyard') return null;
            const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!srcLoc || srcLoc.fieldName !== 'battlefield') return null;
            return [{ ...action, payload: { ...payload, toField: 'exile' } }];
        },
    },
    gy_to_exile: {
        replace: (state, action, effect) => {
            if (action.type !== 'MOVE_ENTITY') return null;
            const payload = action.payload as { entityId: string; toField: string; toPlayerId?: string } | undefined;
            if (!payload || payload.toField !== 'graveyard' || payload.toPlayerId !== effect.targetId) return null;
            return [{ ...action, payload: { ...payload, toField: 'exile' } }];
        },
    },
    // Narset / Leovold: "each opponent can't draw more than one card each
    // turn" — a PROHIBITION modeled as replacing the surplus DRAW_CARD with
    // nothing. Source-anchored (def `replacements`), so it lives with the
    // permanent. The pre-draw counter read is exact: the first draw sees 0.
    draw_limit: {
        replace: (state, action, effect) => {
            if (action.type !== 'DRAW_CARD') return null;
            const drawer = action.payload?.playerId as string | undefined;
            const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!drawer || !srcLoc || srcLoc.fieldName !== 'battlefield') return null;
            if (drawer === srcLoc.playerId) return null; // controller draws freely
            if ((state.counters.cards_drawn_this_turn[drawer] ?? 0) < 1) return null;
            return []; // the draw simply does not happen
        },
    },
    // Hullbreacher: an opponent's non-first-of-their-draw-step draw becomes
    // a Treasure for you instead.
    hullbreach: {
        replace: (state, action, effect) => {
            if (action.type !== 'DRAW_CARD') return null;
            const drawer = action.payload?.playerId as string | undefined;
            const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!drawer || !srcLoc || srcLoc.fieldName !== 'battlefield') return null;
            if (drawer === srcLoc.playerId) return null;
            // Exempt the first draw of the drawer's own draw step.
            if (state.turnState.phaseId === 'draw' && state.turnState.activePlayerId === drawer
                && (state.counters.cards_drawn_this_turn[drawer] ?? 0) === 0) return null;
            // A "draw N" chain replaces ONE draw per interception — keep the
            // chain's continuation alive so each remaining draw is judged
            // (and replaced) on its own trip through the interceptor.
            const count = (action.payload?.count as number | undefined) ?? 1;
            return [
                ...mintCreatureTokens(state, 'treasure_token', srcLoc.playerId!, 1),
                ...(count > 1 ? [{ type: 'DRAW_CARD', payload: { playerId: drawer, count: count - 1 } } as GameAction] : []),
            ];
        },
    },
    // Containment Priest: a nontoken creature entering WITHOUT being cast
    // (its move originates anywhere but the stack) is exiled instead.
    containment: {
        replace: (state, action, effect) => {
            if (action.type !== 'MOVE_ENTITY') return null;
            const payload = action.payload as { entityId?: string; toField?: string; toPlayerId?: string } | undefined;
            if (!payload?.entityId || payload.toField !== 'battlefield') return null;
            const priest = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!priest || priest.fieldName !== 'battlefield') return null;
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, payload.entityId);
            if (!loc || loc.fieldName === 'stack') return null; // cast normally
            const inst = loc.entity as MtgCardInstance;
            if (inst.isToken === true) return null;
            if (!getCardBehavior(getMtgDsl(), inst).types.includes('creature')) return null;
            return [{ ...action, payload: { ...action.payload, toField: 'exile' } }];
        },
    },
    // Dauthi Voidwalker: cards bound for an OPPONENT's graveyard are exiled
    // with a void counter instead. Source-anchored (registered on entry via
    // def `replacements`), so it lives and dies with the Dauthi.
    dauthi_void: {
        replace: (state, action, effect) => {
            if (action.type !== 'MOVE_ENTITY') return null;
            const payload = action.payload as { entityId: string; toField: string; toPlayerId?: string } | undefined;
            if (!payload || payload.toField !== 'graveyard' || !payload.toPlayerId) return null;
            const dauthi = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!dauthi || dauthi.fieldName !== 'battlefield') return null;
            if (payload.toPlayerId === dauthi.playerId) return null; // own graveyard untouched
            return [
                { ...action, payload: { ...payload, toField: 'exile' } },
                modifyEntityCounter({ entityId: payload.entityId, counterKey: 'voidCounter', operation: 'set', value: true }),
            ];
        },
    },
    // "If [target] would die this turn, exile it instead": rewrite the pending
    // departure's destination and consume the effect (one-shot — an object
    // dies at most once, and self-removal is also what keeps the rewritten
    // event from matching again on its second trip through the interceptor).
    //
    // Two dying paths converge here, so the rider is NOT creature-only (Serra
    // Paragon recasts ANY permanent MV≤3):
    //   • Creatures die via CREATURE_DIED — matched directly.
    //   • Non-creature permanents (artifacts/enchantments/planeswalkers/lands)
    //     leave via a raw MOVE_ENTITY→graveyard. The `replaceAction` chokepoint
    //     stamps every battlefield departure `zc:true` and re-feeds it, so we
    //     see the zc-marked move here (the fresh, unstamped move is intercepted
    //     by the zc synthesis first and never reaches the registry). Matching on
    //     `zc:true` guarantees a battlefield origin; `toField:'graveyard'` is
    //     what "would die" means (a bounce to hand or an already-exile move is
    //     not a death). Mirrors dauthi_void's MOVE_ENTITY rewrite above.
    // Etching of Kumano: "If a creature dealt damage this turn by a source you
    // controlled would die, exile it instead." STANDING (never self-consumes,
    // unlike exile_on_death); reads the victim's damagedByPlayers provenance
    // CSV (stamped by applyMtgDamage under the tracksDamageSources gate).
    etching_exile: {
        replace: (state, action, effect) => {
            const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!srcLoc || srcLoc.fieldName !== 'battlefield') return null;
            const etcher = srcLoc.playerId!;
            const damagedByEtcher = (id: string): boolean => {
                const vLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
                const csv = (vLoc?.entity.counters?.damagedByPlayers as string | undefined) ?? '';
                return csv.split(',').filter(Boolean).includes(etcher);
            };
            if (action.type === 'CREATURE_DIED') {
                const payload = action.payload as { entityId: string; toZone: string } | undefined;
                if (!payload || payload.toZone === 'exile' || !damagedByEtcher(payload.entityId)) return null;
                return [{ ...action, payload: { ...payload, toZone: 'exile' } }];
            }
            return null;
        },
    },
    exile_on_death: {
        replace: (state, action, effect) => {
            // Optional life-gain rider (Serra Paragon): the controller gains N
            // life at the same moment the death is replaced by an exile.
            const lifeFor = effect.counters?.gainLifeFor as string | undefined;
            const lifeAmt = effect.counters?.gainLifeAmount as number | undefined;
            const life = lifeFor && lifeAmt ? gainLife(state, lifeFor, lifeAmt) : [];
            if (action.type === 'CREATURE_DIED') {
                const payload = action.payload as { entityId: string; toZone: string } | undefined;
                if (!payload || payload.entityId !== effect.targetId || payload.toZone === 'exile') return null;
                return [
                    removeEffect({ instanceId: effect.instanceId }),
                    { ...action, payload: { ...payload, toZone: 'exile' } },
                    ...life,
                ];
            }
            if (action.type === 'MOVE_ENTITY') {
                const payload = action.payload as { entityId?: string; toField?: string; zc?: boolean } | undefined;
                if (!payload || payload.zc !== true || payload.entityId !== effect.targetId || payload.toField !== 'graveyard') return null;
                return [
                    removeEffect({ instanceId: effect.instanceId }),
                    { ...action, payload: { ...payload, toField: 'exile' } },
                    ...life,
                ];
            }
            return null;
        },
    },
    // Tamiyo, Collector of Tales: "Spells and abilities your opponents control
    // can't cause you to discard cards or sacrifice permanents." The DISCARD
    // half. A SOURCE-anchored row (def `replacements`, so it lives and dies with
    // Tamiyo — exactly Leovold's draw_limit / Dauthi's dauthi_void), whose
    // protected player is read LIVE as the source's controller. A DISCARD_CARD
    // of the protected player's card is prevented (→ []) when its CAUSER is an
    // opponent. Causer = payload.causedBy (stamped ONLY at opponent-forced
    // discard sites — Duress/Hymn/coercion/symmetric wheels) ?? the discarder
    // themselves, so every self-discard (loot/cycling/rummage/own cost) has
    // causer === discarder → never an opponent → never blocked. The SACRIFICE
    // half is a DSL guard (canForceSacrifice), NOT a replacement, because forced
    // sacrifices post a CHOICE (which can't ride the synchronous replaceAction
    // chokepoint); the two halves share THIS row as the protection anchor.
    no_forced_discard_sac: {
        replace: (state, action, effect) => {
            if (action.type !== 'DISCARD_CARD') return null;
            const src = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
            if (!src || src.fieldName !== 'battlefield') return null;
            const protectedPlayer = src.playerId;
            const p = action.payload as { playerId?: string; causedBy?: string } | undefined;
            if (!p || p.playerId !== protectedPlayer) return null;
            const causer = p.causedBy ?? p.playerId;
            if (causer === protectedPlayer) return null; // self-caused discard — allowed
            return []; // opponent-forced discard is prevented (no card leaves hand)
        },
    },
};

/** Is `player` shielded by a live Tamiyo-style "opponents can't make you
 *  discard/sacrifice" static? True when a no_forced_discard_sac replacement row
 *  is sourced by a battlefield permanent that `player` controls. Shared by the
 *  DISCARD replacement (above, per-row) and the SACRIFICE guard below. */
export function forcedActionShielded(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    player: string
): boolean {
    return (state.effects ?? []).some(e => {
        if (e.key !== 'no_forced_discard_sac' || e.kind !== 'replacement') return false;
        const src = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, e.sourceInstanceId);
        return src?.fieldName === 'battlefield' && src.playerId === player;
    });
}

/** Can `causer`'s spell/ability force `victim` to sacrifice a permanent? False
 *  ONLY when `victim` is shielded (Tamiyo) AND `causer` is an opponent — a
 *  victim may always sacrifice to their OWN effect. THE gate every
 *  opponent-forced sacrifice consults; sacrifice-as-your-own-cost
 *  (ability.sacrificePermanent, "Sacrifice a creature: …") NEVER does. */
export function canForceSacrifice(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    victim: string,
    causer: string
): boolean {
    if (causer === victim) return true;
    return !forcedActionShielded(state, victim);
}

/** Post the shared edict choice ("~ sacrifices a permanent of their choice") to
 *  `victim` — the consolidated opponent-forced-sacrifice edict helper. Gated by
 *  canForceSacrifice (skips a Tamiyo-shielded victim) AND the totality law
 *  (skips when no qualifying permanent exists — never post an unanswerable
 *  pick). Behaviour-preserving for an unshielded victim: identical to the
 *  inline `.some(qualifies) ? postChoice(...) : []` the edicts used before.
 *  `mode` is written to the sheoldreds_edict/pick choice; `qualifies` is the
 *  per-mode legality predicate; `uniq` disambiguates the posted choice. */
export function forceSacrifice(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    victim: string,
    opts: {
        causer: string;
        mode: string;
        qualifies: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, c: MtgCardInstance) => boolean;
        uniq: string;
    }
): GameAction[] {
    if (!canForceSacrifice(state, victim, opts.causer)) return [];
    if (!(state.fields.battlefield[victim] || []).some(c => opts.qualifies(state, c))) return [];
    return postChoice(state, choiceTemplateId('sheoldreds_edict', 'pick'), victim, { mode: opts.mode }, opts.uniq);
}

/** validateTargets factory: "counter target [qualified] spell" — a spell on
 *  the stack (not an ability, CR 113.3b), optionally restricted. Shared by
 *  the whole counterspell suite. */
export function targetStackSpell(opts: {
    noncreature?: boolean;
    creatureOnly?: boolean;
    /** "with power or toughness N or less" (Stern Scolding). */
    maxPowerOrToughness?: number;
} = {}): NonNullable<MtgCardDef['validateTargets']> {
    return (state, targets) => {
        if (targets.length !== 1) return 'Requires exactly one target spell.';
        const target = state.fields.stack.find(c => c.id === targets[0]);
        if (!target) return `'${targets[0]}' is not a spell on the stack.`;
        const b = getCardBehavior(getMtgDsl(), target);
        if (b.types.includes('ability')) return `'${target.name}' is an ability, not a spell — it can't be countered.`;
        if (target.counters?.cantBeCountered === true) return `'${target.name}' can't be countered.`;
        // "This spell can't be countered" — a printed static on the spell itself
        // (Hexing Squelcher, protected on the stack before its battlefield
        // static exists).
        if (b.uncounterable === true) return `'${target.name}' can't be countered.`;
        // "Spells you control can't be countered" — a battlefield static
        // (Hexing Squelcher) shielding every spell its controller controls.
        const spellController = target.counters?.controller as string | undefined;
        if (spellController && (state.fields.battlefield[spellController] || []).some(c =>
            c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).grantsUncounterable === true)) {
            return `'${target.name}' can't be countered.`;
        }
        // "Spells can't be countered" — EVERY spell (Lier, Disciple of the
        // Drowned): any battlefield, any controller, abilitiesLost-gated.
        if (state.players.some(p => (state.fields.battlefield[p] || []).some(c =>
            c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).spellsCantBeCountered === true))) {
            return `'${target.name}' can't be countered (a battlefield static).`;
        }
        if (opts.noncreature && b.types.includes('creature')) return `'${target.name}' is a creature spell.`;
        if (opts.creatureOnly && !b.types.includes('creature')) return `'${target.name}' is not a creature spell.`;
        if (opts.maxPowerOrToughness !== undefined
            && !((b.power !== undefined && b.power <= opts.maxPowerOrToughness)
                || (b.toughness !== undefined && b.toughness <= opts.maxPowerOrToughness))) {
            return `'${target.name}' does not have power or toughness ${opts.maxPowerOrToughness} or less.`;
        }
        return true;
    };
}

/** Post the "pay {N} or this spell is countered" obligation to a stack
 *  spell's controller — Spell Stutter's choice template, shared verbatim by
 *  Phantom Interference's counter mode (same clause, same key). */
export function postPayOrCounter(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    targetSpell: MtgCardInstance,
    amount: number,
    /** "Counter target spell unless its controller pays N — if countered this
     *  way, put it in `toZone` instead of the graveyard." The same generic
     *  destination SPELL_COUNTERED already honors (No More Lies → 'exile'),
     *  passed straight through to the shared `pay_or_counter` choice. Omit for
     *  the default owner's-graveyard counter. */
    toZone?: keyof MtgFields & string
): GameAction[] {
    const controller = (targetSpell.counters?.controller as string | undefined)
        ?? state.turnState.activePlayerId!;
    return postChoice(state, 'pay_or_counter', controller, {
        spell: targetSpell.id, amount, ...(toZone ? { toZone } : {}),
    }, targetSpell.id);
}

/** validateCast: sorcery-speed timing — own turn, main phase, empty stack. The
 *  default for sorceries AND creature spells (CR 117.1a); flash cards override
 *  it per-card. */
export const sorcerySpeed: NonNullable<MtgCardDef['validateCast']> = (state, _card, casterId) => {
    if (casterId !== state.turnState.activePlayerId) {
        return 'A sorcery-speed spell can only be cast during your own turn.';
    }
    if (state.turnState.phaseId !== 'main1' && state.turnState.phaseId !== 'main2') {
        return `A sorcery-speed spell can only be cast during a main phase (current: '${state.turnState.phaseId}').`;
    }
    if (state.fields.stack.length > 0) {
        return 'A sorcery-speed spell can only be cast while the stack is empty.';
    }
    return true;
};

// ─── Phase helpers ───────────────────────────────────────────────────────────

export const priorityPhase = createPriorityPhase<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>();
export const priorityAction = createPriorityAction<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>();

/** Stack-aware EXCHANGE_PRIORITY (guard + execute) from the shared factory: the
 *  pass/rotate plus "all pass over a non-empty stack ⇒ resolve top". actions.ts
 *  spreads this and attaches MTG's enumerate. */
export const stackPriorityAction = createStackPriorityAction<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>({
    stackField: 'stack',
    resolveTopAction: { type: 'RESOLVE_TOP_OF_STACK', payload: {} },
});

/** Mana pools empty as the game moves between steps/phases (CR 500.4). This hook runs
 *  onExit of each step. Only emits actions for non-empty pools. */
const COMBAT_STEPS = new Set(['combat_start', 'combat_attackers', 'combat_blockers', 'combat_damage_first', 'combat_damage', 'combat_end']);

/** Multiset intersection of two mana strings (per-letter min). */
function retainMana(pool: string, floor: string): string {
    const avail = [...pool];
    let kept = '';
    for (const ch of floor) {
        const i = avail.indexOf(ch);
        if (i >= 0) { kept += ch; avail.splice(i, 1); }
    }
    return kept;
}

/** Produce mana: append `pips` to `playerId`'s mana pool as an effect (Dark
 *  Ritual, Manamorphose, Chandra's +1, Firebending, …). THE mana-production
 *  constructor — always use this instead of hand-rolling
 *  `set`-of-"pool + pips": it emits the internal `ADD_FLOATING_MANA`, whose
 *  RELATIVE append composes when two productions are computed against one
 *  snapshot (sibling actions or two trigger handles in one settle) — an
 *  absolute `set` from the snapshot pool clobbers (spec §4.1a). `poolId`
 *  routes to a restricted / combat-persistent pool when the card produces one
 *  (e.g. `floating_mana_combat` for Firebending). */
export function addFloatingMana(
    playerId: string,
    pips: string,
    poolId: 'floating_mana' | 'floating_mana_restricted' | 'floating_mana_artifact'
        | 'floating_mana_legendary' | 'floating_mana_combat' | 'floating_mana_haste' = 'floating_mana'
): GameAction {
    return { type: 'ADD_FLOATING_MANA', playerId, payload: { pips, poolId } };
}

export function emptyManaPools(state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): GameAction[] {
    const actions: GameAction[] = [];
    // Firebending ("you don't lose this mana as steps and phases end until
    // end of combat"): inside combat, the combat pool is a per-letter FLOOR
    // retained in floating_mana across step boundaries — already-spent
    // letters shrink the floor. Combat over → everything empties.
    const inCombat = COMBAT_STEPS.has(state.turnState.phaseId ?? '') && state.turnState.phaseId !== 'combat_end';
    for (const p of state.players) {
        const floating = state.counters.floating_mana[p] ?? '';
        const combatFloor = state.counters.floating_mana_combat[p] ?? '';
        const kept = inCombat ? retainMana(floating, combatFloor) : '';
        if (floating !== kept) {
            actions.push(modifyCounter({ counterId: 'floating_mana', playerId: p, operation: 'set', value: kept }));
        }
        if (combatFloor !== kept) {
            actions.push(modifyCounter({ counterId: 'floating_mana_combat', playerId: p, operation: 'set', value: kept }));
        }
        if ((state.counters.floating_mana_restricted[p] ?? '') !== '') {
            actions.push(modifyCounter({ counterId: 'floating_mana_restricted', playerId: p, operation: 'set', value: '' }));
        }
        if ((state.counters.floating_mana_typed[p] ?? '') !== '') {
            actions.push(modifyCounter({ counterId: 'floating_mana_typed', playerId: p, operation: 'set', value: '' }));
        }
        if ((state.counters.floating_mana_artifact[p] ?? '') !== '') {
            actions.push(modifyCounter({ counterId: 'floating_mana_artifact', playerId: p, operation: 'set', value: '' }));
        }
        if ((state.counters.floating_mana_legendary[p] ?? '') !== '') {
            actions.push(modifyCounter({ counterId: 'floating_mana_legendary', playerId: p, operation: 'set', value: '' }));
        }
        if ((state.counters.floating_mana_haste[p] ?? '') !== '') {
            actions.push(modifyCounter({ counterId: 'floating_mana_haste', playerId: p, operation: 'set', value: '' }));
        }
    }
    return actions;
}

/** A standard priority-gated MTG step: passes reset + priority to active player
 *  (the shared pattern). Mana pools are emptied at each phase's `onExit` (the
 *  CR 500.4 chokepoint `emptyManaPools`), NOT on entry — a step's mana stays
 *  spendable right up until the step ends. The stack-empty check
 *  on shouldAdvance encodes CR 500.2 — a step can't end while the stack is
 *  occupied (all-pass with spells pending resolves the top instead; see
 *  EXCHANGE_PRIORITY). The pass counter never actually reaches the threshold
 *  with a non-empty stack, but the phase rule is stated here, not implied by
 *  pass-counter choreography. */
export const manaStep: Pick<
    import('@cardinal/engine/engine/types.js').PhaseDefinition<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    'shouldAdvance' | 'onEnter'
> = {
    shouldAdvance: (state, lastAction) =>
        // "End the turn" (CR 728, Ultima): fast-forward every step — no
        // priority round — until cleanup resets the flag. A pending choice or
        // live stack still holds (728.1a exiled the stack; anything else
        // pending must settle first).
        (state.counters.end_turn_requested === true
            && state.fields.stack.length === 0 && pendingChoice(state) === null)
        || (priorityPhase.shouldAdvance(state, lastAction) && state.fields.stack.length === 0
        // A step also can't end while a resolution awaits a decision. (Redundant
        // in practice — the freeze keeps the pass count at 0 — but the phase
        // rule is stated here, not implied by guard choreography.)
        && pendingChoice(state) === null),
    onEnter: (state) => priorityPhase.onEnter?.(state) ?? [],
};


/**
 * ─── Auto-payment (CR 601.2g-h) ──────────────────────────────────────────────
 * Casting does not require pre-floated mana: mana abilities are activated
 * DURING payment. planManaPayment computes an exact plan — floating pools
 * first (restricted before general, mirroring payTwoPools), then untapped
 * sources, most-constrained producer first for colored pips. CAST_SPELL /
 * ACTIVATE_ABILITY guards accept whenever a plan exists and their executes
 * emit the plan's taps as part of payment. Null = genuinely unpayable.
 */
export interface ManaTapPlan {
    taps: { permanentId: string; abilityKey?: string; produces: string; restricted: boolean; restriction?: 'creature' | 'artifact' | 'legendary' | 'chosenType' }[];
}

/** Parse the typed pool CSV ("Human:UB,Goblin:R") into entries. */
export function parseTypedPool(csv: string): { type: string; symbols: string }[] {
    return csv.split(',').filter(Boolean).map(e => {
        const i = e.indexOf(':');
        return { type: e.slice(0, i), symbols: e.slice(i + 1) };
    }).filter(e => e.symbols.length > 0);
}

/** Serialize typed-pool entries back to the CSV (empty entries dropped). */
export function serializeTypedPool(entries: { type: string; symbols: string }[]): string {
    return entries.filter(e => e.symbols.length > 0).map(e => `${e.type}:${e.symbols}`).join(',');
}

/** The symbols in `csv` spendable on a spell with `subtypes` — the Cavern
 *  gate: only entries whose type the spell carries. */
export function eligibleTypedMana(csv: string, subtypes: readonly string[]): string {
    return parseTypedPool(csv).filter(e => subtypes.includes(e.type)).map(e => e.symbols).join('');
}

export function planManaPayment(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string,
    cost: string,
    opts: { forCreatureSpell?: boolean; forArtifactSpell?: boolean; forLegendarySpell?: boolean; forSubtypes?: readonly string[]; forSpell?: boolean; excludeSourceId?: string;
        /** Manual-payment mode (full-control cast, batch 6 C): plan from the
         *  FLOATING POOLS ONLY — never auto-tap a source. A null plan then
         *  means "the float doesn't cover it yet", which is exactly the
         *  disabled-CAST signal the client needs. */
        poolsOnly?: boolean } = {}
): ManaTapPlan | null {
    if (cost.includes('(')) {
        // Hybrid pips: DON'T just take the first payable variant — that taps
        // sources (and the wrong colors) even when floating mana already covers
        // another variant (evoke Wistfulness with {U}{U} floated would tap two
        // Forests for the (GU)(GU) → 'GG' variant, leaving the float unspent and
        // firing the wrong ETB mode). Pick the variant needing the FEWEST taps —
        // i.e. the one that spends the most existing pool mana — keeping
        // expandHybridCosts' order as the tiebreak so the executor's payPools
        // (same order, first-payable) resolves to the same concrete variant:
        // the minimal taps make every earlier variant infeasible from the pool.
        let best: ManaTapPlan | null = null;
        for (const variant of expandHybridCosts(cost)) {
            const plan = planManaPayment(state, playerId, variant, opts);
            if (plan !== null && (best === null || plan.taps.length < best.taps.length)) {
                best = plan;
                if (best.taps.length === 0) break; // nothing beats spending only the float
            }
        }
        return best;
    }
    const parsed = parseCost(cost);
    const forCreature = opts.forCreatureSpell === true;
    const forArtifact = opts.forArtifactSpell === true;
    const forLegendary = opts.forLegendarySpell === true;
    // Haste-rider mana (Arena of Glory) pays for ANY spell (only CAST_SPELL
    // spends it), so it merges into the general pool for spell-cast feasibility.
    const generalPool = [
        ...(state.counters.floating_mana[playerId] ?? '').split('').filter(Boolean),
        ...(opts.forSpell ? (state.counters.floating_mana_haste[playerId] ?? '').split('').filter(Boolean) : []),
    ];
    // Applicable RESTRICTED pools merge for feasibility (the executor pays
    // through payPools with exact per-pool remainders).
    const restrictedPool = [
        ...(forCreature ? (state.counters.floating_mana_restricted[playerId] ?? '').split('') : []),
        // Cavern's typed pool: only symbols whose type the spell carries.
        ...(forCreature ? eligibleTypedMana(state.counters.floating_mana_typed[playerId] ?? '', opts.forSubtypes ?? []).split('') : []),
        ...(forArtifact ? (state.counters.floating_mana_artifact[playerId] ?? '').split('') : []),
        ...(forLegendary ? (state.counters.floating_mana_legendary[playerId] ?? '').split('') : []),
    ].filter(Boolean);

    interface Source { permanentId: string; penalty: number; options: { abilityKey?: string; produces: string; restricted: boolean; restriction?: 'creature' | 'artifact' | 'legendary' | 'chosenType' }[] }
    // Utility penalty: among sources that pay a requirement EQUALLY WELL, prefer
    // a plain land over one whose tap costs the board something else. Tapping a
    // creature (a creature-land that's been animated, a mana-dork) spends a
    // potential attacker/blocker; a land with a non-mana activated ability
    // (a man-land's animate, a utility land) is worth keeping untapped for that
    // option. A basic/plain land scores 0 and therefore wins every tie. This is
    // ONLY a tiebreak — the most-constrained-per-pip ordering below stays primary.
    const sourcePenalty = (perm: MtgCardInstance): number => {
        const b = getCardBehavior(getMtgDsl(), perm);
        return (isCreatureNow(state, perm) ? 2 : 0) + (Object.keys(b.abilities ?? {}).length > 0 ? 1 : 0);
    };
    const sources: Source[] = [];
    for (const perm of opts.poolsOnly ? [] : (state.fields.battlefield[playerId] || [])) {
        if (perm.id === opts.excludeSourceId) continue; // {T}-cost source can't also pay mana
        if (perm.counters?.tapped) continue;
        const options: Source['options'] = [];
        for (const [abilityKey, mode] of Object.entries(manaOptionsFor(state, perm))) {
            // Never auto-plan an ability that spends a hidden resource —
            // sacrifice (Lotus Petal/Black Lotus/LED), life (horizon lands,
            // Mana Confluence), or self-damage (Ancient Tomb). Implicit
            // resource loss is a blunder, not a payment simplification:
            // activate explicitly, cast off the float.
            if (mode.sacrificeSource || (mode.lifeCost ?? 0) > 0 || (mode.selfDamage ?? 0) > 0) continue;
            // Charge-for-mana (Pentad Prism) spends a stored counter — a
            // hidden resource; activate explicitly, cast off the float.
            // Tapping a permanent (Urza) is likewise a deliberate resource.
            if (mode.removeCounter || mode.sacrificePermanent || mode.tapPermanent || mode.exertSource) continue;
            // Nested payments never auto-plan (Chromatic Star's {1}: …);
            // exhaust groups are once-ever resources — same rule as LED.
            // oncePerTurn is a per-turn resource (Vivi) — likewise manual.
            if (mode.manaCost !== undefined || mode.exhaustGroup !== undefined || mode.oncePerTurn) continue;
            // "Activate only if you control a [subtype]" (the verges).
            if (mode.onlyIfControlsSubtype && !controlsAnySubtype(state, playerId, mode.onlyIfControlsSubtype)) continue;
            const restricted = mode.restriction !== undefined;
            const restriction = mode.restriction;
            if (restriction === 'creature' && !forCreature) continue;
            if (restriction === 'artifact' && !forArtifact) continue;
            if (restriction === 'legendary' && !forLegendary) continue;
            // Cavern: its colored mana pays only for a creature spell OF THE
            // SOURCE'S chosen type.
            if (restriction === 'chosenType'
                && !(forCreature && (opts.forSubtypes ?? []).includes(perm.counters?.chosenType as string))) continue;
            const produces = mode.producesDynamic ? mode.producesDynamic(state, playerId) : mode.produces;
            if (produces.length === 0) continue; // a dry Cradle taps for nothing
            // 'tap' is the producesMana shorthand — ACTIVATE_MANA_ABILITY resolves it with
            // no abilityKey at all.
            options.push({ ...(abilityKey !== 'tap' ? { abilityKey } : {}), produces, restricted, ...(restriction !== undefined ? { restriction } : {}) } as Source['options'][number]);
        }
        if (options.length > 0) sources.push({ permanentId: perm.id, penalty: sourcePenalty(perm), options });
    }

    const taps: ManaTapPlan['taps'] = [];

    // The plan SIMULATES the pools through its own taps: tapping a source
    // credits its full production to the (virtual) pool, and each pip/generic
    // point is then consumed from the pool — so a multi-mana source (Sol Ring
    // 'CC', the monoliths 'CCC') paying one requirement correctly leaves its
    // excess available for the rest of the cost, exactly as the executor's
    // tap-then-pay would float it.
    const tapSource = (src: Source, opt: Source['options'][number]): void => {
        taps.push({ permanentId: src.permanentId, ...(opt.abilityKey !== undefined ? { abilityKey: opt.abilityKey } : {}), produces: opt.produces, restricted: opt.restricted, ...(opt.restriction !== undefined ? { restriction: opt.restriction } : {}) });
        (opt.restricted ? restrictedPool : generalPool).push(...opt.produces.split(''));
    };

    // colored pips: pools first, then the most-constrained source producing it
    for (const color of parsed.colored) {
        let i = restrictedPool.indexOf(color);
        if (i !== -1) {
            restrictedPool.splice(i, 1);
            continue;
        }
        i = generalPool.indexOf(color);
        if (i !== -1) {
            generalPool.splice(i, 1);
            continue;
        }
        let pick = -1;
        let fewest = Infinity;
        let bestPenalty = Infinity;
        sources.forEach((src, idx) => {
            if (!src.options.some(o => o.produces.includes(color))) return;
            // most-constrained producer first (primary); among equally-constrained
            // producers, the plainer land (lower utility penalty) wins the tie.
            if (src.options.length < fewest
                || (src.options.length === fewest && src.penalty < bestPenalty)) {
                fewest = src.options.length;
                bestPenalty = src.penalty;
                pick = idx;
            }
        });
        if (pick === -1) return null;
        const [src] = sources.splice(pick, 1);
        const opt = src!.options.find(o => o.produces.includes(color))!;
        tapSource(src!, opt);
        const paid = (opt.restricted ? restrictedPool : generalPool).indexOf(color);
        (opt.restricted ? restrictedPool : generalPool).splice(paid, 1);
    }

    // generic: pool leftovers (restricted first, colorless-first within the
    // general pool — matching payMana's spend order so guard ≡ execute), then
    // any remaining source, crediting each tap's full production.
    let generic = parsed.generic;
    while (generic > 0) {
        if (restrictedPool.length > 0) {
            restrictedPool.splice(0, 1);
            generic--;
            continue;
        }
        if (generalPool.length > 0) {
            const i = generalPool.indexOf('C');
            generalPool.splice(i === -1 ? 0 : i, 1);
            generic--;
            continue;
        }
        // Generic pips accept any source, so prefer the plainest land (lowest
        // utility penalty) — keep creature-lands and utility lands untapped when
        // a basic can pay. Battlefield order breaks a penalty tie (stable).
        if (sources.length === 0) return null;
        let gi = 0;
        for (let k = 1; k < sources.length; k++) if (sources[k]!.penalty < sources[gi]!.penalty) gi = k;
        const [src] = sources.splice(gi, 1);
        // spend restricted-eligible production before flexible general mana
        const opt = src!.options.find(o => o.restricted) ?? src!.options[0]!;
        tapSource(src!, opt);
    }
    return { taps };
}

/**
 * Could `playerId` cast anything right now (timing-legal + payable per
 * planManaPayment)? Exact, unlike the earlier heuristic. Kept as a query for
 * clients/bots/search — with auto-payment in the guards, availableActions
 * already reflects it, so most callers can read the offers instead.
 */
export function couldCastAfterTapping(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    playerId: string
): boolean {
    for (const card of state.fields.hand[playerId] || []) {
        const behavior = getCardBehavior(getMtgDsl(), card);
        if (!behavior.validateCast) continue;
        if (behavior.validateCast(state, card, playerId) !== true) continue;
        if (planManaPayment(state, playerId, castingCost(state, card, playerId), { forSpell: true, forCreatureSpell: behavior.types.includes('creature'), forSubtypes: behavior.subtypes ?? [] })) return true;
    }
    return false;
}
