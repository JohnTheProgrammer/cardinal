import { GameState, GameAction } from '../../engine/types.js';
import { getCardBehavior, findEntity } from '../../engine/index.js';
import { moveEntity } from './writes.js';
import { foldStatModifiers, registerEntityEffects as registerEffects } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef, GACardInstance, GATriggerDef } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;

// ─── Cost & payment helpers ────────────────────────────────────────────────────
//
// GA has no mana. The two cost kinds are paid two different ways (see
// docs/ga-rules-verified.md):
//  - RESERVE cost (main-deck cards): the player CHOOSES N cards from hand and
//    moves them to the memory zone face-down. Front-loaded as a `payment: string[]`
//    payload on the activation (the established "your own decision at initiation
//    time rides the payload" criterion — like MTG kicker targets), validated and
//    paid here.
//  - MEMORY cost (materialize): banish N cards at RANDOM from memory (+ optional
//    chosen Floating-Memory substitution). That path is a randomness continuation
//    and lives with the materialize action (Task #7), not here.

/** The lifted template id for a choice authored inline on a card (GACardDef.choices).
 *  Card ids and choice ids share one namespace, so `<cardId>_<key>` keeps a spawned
 *  choice provably distinct from any card — liftInlineChoices throws on collision. */
export function choiceTemplateId(cardId: string, key: string): string {
    return `${cardId}_${key}`;
}

/** The printed reserve cost (main-deck activation). Cost reductions (Efficiency,
 *  class-bonus "costs N less") fold in later waves — this returns the base. */
export function printedReserveCost(behavior: GACardDef): number {
    return behavior.reserveCost ?? 0;
}

/** The card's behavior with its [Class Bonus] grants folded in — THE one place the
 *  class-bonus condition lives. `playerId` is whichever player the rule cares about
 *  at this read site (the actor for costs, the DEFENDER for intercept, the paying
 *  player for Floating Memory) — not necessarily the card's controller. Evaluated
 *  against current state on every read so leveling into/out of a class match is
 *  honored live; the result must never be persisted onto an entity. */
export function effectiveBehavior(state: GAState, playerId: string, behavior: GACardDef): GACardDef {
    if (!behavior.classBonus || !championClassMatches(state, playerId, behavior)) return behavior;
    return { ...behavior, ...behavior.classBonus };
}

/** The reserve cost actually charged: the printed cost minus a Class-Bonus
 *  reduction ([Class Bonus] "costs N less to activate") when the actor's champion
 *  shares this card's class. Floored at 0. All reserve validation/payment flows
 *  through here so the discount can never diverge between the guard and execute. */
export function effectiveReserveCost(state: GAState, actor: string, behavior: GACardDef): number {
    const eff = effectiveBehavior(state, actor, behavior);
    const base = printedReserveCost(eff);
    // Flat "costs N less" reduction (Fireball's [Class Bonus] −2). No printed card
    // carries both this and Efficiency, but they'd simply stack if one did.
    const flat = eff.costReduction ?? 0;
    // Efficiency: costs LV less (LV = the actor's champion's current, folded level).
    const lv = eff.efficiency ? championLevel(state, actor) : 0;
    // State-conditional reduction (champion attacked / dealt combat damage this turn).
    const conditional = eff.conditionalCostReduction?.(state, actor) ?? 0;
    return Math.max(0, base - flat - lv - conditional);
}

/** The printed memory cost (materialization). Reductions fold in later waves. */
export function printedMemoryCost(behavior: GACardDef): number {
    return behavior.memoryCost ?? 0;
}

/**
 * Validates a chosen reserve payment: exactly `cost` distinct cards, each in the
 * paying player's hand, none of them the card being activated. Returns true or a
 * rejection reason (so a guard can prepend it). THE TOTALITY / satisfiability
 * concern is the caller's: a player who can't afford a card simply can't legally
 * activate it (there is no pending choice here to deadlock).
 */
export function validateReservePayment(
    state: GAState,
    playerId: string,
    paymentIds: unknown,
    cost: number,
    excludeCardId?: string,
): true | string {
    if (!Array.isArray(paymentIds)) {
        return cost === 0 ? true : `Reserve cost ${cost} requires a 'payment' array of ${cost} hand card id(s).`;
    }
    const ids = paymentIds as string[];
    if (ids.length !== cost) {
        return `Reserve cost is ${cost}, but ${ids.length} payment card(s) were chosen.`;
    }
    if (new Set(ids).size !== ids.length) {
        return 'A card cannot be used to pay a reserve cost more than once.';
    }
    const hand = state.fields.hand[playerId] ?? [];
    const handIds = new Set(hand.map(c => c.id));
    for (const id of ids) {
        if (id === excludeCardId) {
            return 'A card cannot pay for its own reserve cost.';
        }
        if (!handIds.has(id)) {
            return `Payment card '${id}' is not in ${playerId}'s hand.`;
        }
    }
    return true;
}

/**
 * Pays a reserve cost: move each chosen hand card into the memory zone
 * face-down (memory is visibleToOwner, so "face-down" — hidden from opponents —
 * falls out of the field's visibility). Each id names a distinct card, so these
 * sibling moves don't race. Assumes {@link validateReservePayment} already passed.
 */
export function payReserve(playerId: string, paymentIds: string[]): GameAction[] {
    return paymentIds.map(id => moveEntity({ entityId: id, toField: 'memory', toPlayerId: playerId }));
}

/** The champion a player controls, or undefined mid-level. (Shared read used by
 *  class-bonus gates and combat.) */
export function championOf(state: GAState, playerId: string): GACardInstance | undefined {
    return (state.fields.field[playerId] ?? []).find(
        e => getCardBehavior(getGrandArchiveDsl(), e).type === 'champion');
}

/** The player who controls `instance` (its zone-partition owner, falling back to
 *  the stamped owner for a card caught mid-move — e.g. a just-dead ally). */
export function controllerOf(state: GAState, instance: GACardInstance): string | undefined {
    return findEntity(state, instance.id)?.playerId ?? instance.owner;
}

// ─── Fold family (stats read through modifiers) ─────────────────────────────────

/** A champion's current LEVEL: printed level folded with 'calculateLevel'
 *  modifiers (Magus Disciple's static "+1 level", Arcane Sight's temporary bump).
 *  The newest member of the calculate* fold family. NOTE: leveling legality reads
 *  the PRINTED level (validateLevelUp) — a +level buff boosts effects that read
 *  "LV", it does not let you skip a physical level. */
export function calculateLevel(state: GAState, champ: GACardInstance): number {
    const base = getCardBehavior(getGrandArchiveDsl(), champ).level ?? 0;
    return foldStatModifiers(getGrandArchiveDsl(), state, champ, base, 'calculateLevel');
}

/** The "LV" that costs, damage, and glimpse read — `playerId`'s champion's
 *  current level, or 0 with no champion. */
export function championLevel(state: GAState, playerId: string): number {
    const champ = championOf(state, playerId);
    return champ ? calculateLevel(state, champ) : 0;
}

/** The [Class Bonus] gate: does `playerId`'s champion share a class with `card`?
 *  ("Apply this effect only if your champion's class matches this card's class.")
 *  Evaluated where the bonus would apply, so it tracks champion changes (leveling). */
export function championClassMatches(state: GAState, playerId: string, card: { classes?: string[] }): boolean {
    const champ = championOf(state, playerId);
    if (!champ) return false;
    const champClasses = getCardBehavior(getGrandArchiveDsl(), champ).classes ?? [];
    return (card.classes ?? []).some(c => champClasses.includes(c));
}

/** Build an "On Enter" triggered ability (GA's ETB). It keys on the card's own
 *  MOVE_ENTITY into the `field` zone — the summon/materialize placement IS the
 *  event, so there is no separate/empty enter action — and, like every GA trigger,
 *  fires through collectTriggerFirings and resolves on the Effects Stack. Re-entry
 *  (a future bounce/reanimate) re-fires it, which is correct. Setup-placed level-0
 *  champions don't fire it (onSetup builds the field directly, not via a move). */
export function enterTrigger(
    effect: (state: GAState, self: GACardInstance) => GameAction[],
): GATriggerDef {
    return {
        on: 'MOVE_ENTITY',
        handle: (state, self, action) =>
            action.payload?.toField === 'field' && action.payload?.entityId === self.id
                ? effect(state, self) : [],
    };
}

/** Does this entity's card have the given class? (For stat folds that gate on the
 *  FOLDED entity's own class, e.g. Tome of Knowledge's [Class Bonus] +1 level,
 *  which applies only to a MAGE champion.) */
export function entityHasClass(entity: { entityId: string }, className: string): boolean {
    return (getCardBehavior(getGrandArchiveDsl(), entity as GACardInstance).classes ?? []).includes(className);
}

/** The elements a player's champion currently has ACTIVATED: the active (face)
 *  champion's element PLUS every element from the passed levels beneath it in the
 *  lineage. GA champions accumulate all their levels' elements as they level up
 *  (a Rai leveled up from Spirit of Fire still counts as FIRE), and the lineage
 *  zone retains those passed levels — so the full set is the union of the two. */
export function championElements(state: GAState, pid: string): Set<string> {
    const elements = new Set<string>();
    const champ = championOf(state, pid);
    for (const card of [...(champ ? [champ] : []), ...(state.fields.lineage[pid] ?? [])]) {
        const el = getCardBehavior(getGrandArchiveDsl(), card).element;
        if (el) elements.add(el);
    }
    return elements;
}

/** Does a player OTHER than `actor` control a champion with the given element
 *  ACTIVATED (across all its levels)? Gates the Resonance Baubles. */
export function opponentControlsElementChampion(state: GAState, actor: string, element: string): boolean {
    return state.players.some(pid => pid !== actor && championElements(state, pid).has(element));
}

// ─── Targeting reads (spell / ability targets) ──────────────────────────────────
//
// Targets are chosen at ACTIVATION and ride the payload (like MTG kicker targets,
// never a pending choice — see the plan). These read a payload id back to the live
// instance, gating by what the card may target ("target unit" vs "target ally").

/** The in-play UNIT (ally or champion, on some player's field) named by `id`, or
 *  undefined — the legal-target test for a "target unit" spell (Fireball/Ignite). */
export function targetUnit(state: GAState, id: unknown): GACardInstance | undefined {
    if (typeof id !== 'string') return undefined;
    const loc = findEntity(state, id);
    if (!loc || loc.fieldName !== 'field') return undefined;
    const type = getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance).type;
    return type === 'ally' || type === 'champion' ? (loc.entity as GACardInstance) : undefined;
}

/** The in-play ALLY named by `id`, or undefined — the legal-target test for a
 *  "target ally" spell (Focused Flames; champions are NOT allies). */
export function targetAlly(state: GAState, id: unknown): GACardInstance | undefined {
    const unit = targetUnit(state, id);
    return unit && getCardBehavior(getGrandArchiveDsl(), unit).type === 'ally' ? unit : undefined;
}

// ─── Effect registration (entering play) ────────────────────────────────────────

/** Register a unit's declared triggered abilities and continuous modifiers into
 *  the effect store as it enters play (mirrors Hearthstone's minion resolvePlay).
 *  Triggers anchor to the source; the modifiers here are auras (matchTarget-driven,
 *  no fixed targetId) so they anchor to the source too — both are swept the moment
 *  the unit leaves the live zones (GA_LIVE_FIELDS). Death (`looksBack`) triggers get
 *  one posthumous firing before that sweep. */
export function registerEntityEffects(instance: GACardInstance, behavior: GACardDef): GameAction[] {
    // GA's modifier policy: every declared modifier registers as an untargeted aura
    // (matchTarget-driven, no fixed targetId), anchored to the source like the triggers.
    return registerEffects(instance.id, instance.entityId, behavior,
        b => Object.keys(b.modifiers ?? {}).map(key => ({ key, targetSelf: false })));
}

// ─── Combat reads ───────────────────────────────────────────────────────────────

/** Buff counters on a unit (Training Session). Each grants +1 power AND +1 life. */
export function buffCount(unit: GACardInstance): number {
    return (unit.counters?.buff as number | undefined) ?? 0;
}

/** Does `actor` control something forbidding enlighten-counter payment (Mana
 *  Limiter)? Gates the enlighten-cost ability paths for that player. */
export function controlsEnlightenBlocker(state: GAState, actor: string): boolean {
    return (state.fields.field[actor] ?? []).some(c => getCardBehavior(getGrandArchiveDsl(), c).blocksEnlightenPayment === true);
}

/** A regalia weapon (a regalia with durability), as opposed to a bauble/item regalia. */
export function isWeapon(behavior: GACardDef): boolean {
    return behavior.type === 'regalia' && behavior.durability !== undefined;
}

/** A weapon's effective attack power when a champion attacks with it: printed power
 *  plus any conditional `powerBonus` (Warrior's Longsword's class-gated +1), then any
 *  targeted `calculatePower` modifiers on the weapon (Banner Knight's team +1). */
export function effectiveWeaponPower(state: GAState, pid: string, weapon: GACardInstance): number {
    const b = getCardBehavior(getGrandArchiveDsl(), weapon);
    const base = (b.power ?? 0) + (b.powerBonus?.(state, pid, b) ?? 0);
    return foldStatModifiers(getGrandArchiveDsl(), state, weapon, base, 'calculatePower');
}

/** Is this unit the declared attacker in the current combat? (Phalanx Captain's
 *  "as long as they're attacking".) Only the declared attacker counts — not
 *  retaliators. Empty combat → false. */
export function isAttacking(state: GAState, unitId: string): boolean {
    return state.fields.combat[0]?.counters?.attacker === unitId;
}

/** Count of regalia weapon cards in a player's banishment (Lorraine Crux Knight). */
export function regaliaWeaponsInBanishment(state: GAState, pid: string): number {
    return (state.fields.banish[pid] ?? []).filter(c => isWeapon(getCardBehavior(getGrandArchiveDsl(), c))).length;
}

/** Count of arcane-element Mage Spell cards in a player's banishment (Rai Storm Seer). */
export function arcaneMageSpellsInBanishment(state: GAState, pid: string): number {
    return (state.fields.banish[pid] ?? []).filter(c => {
        const b = getCardBehavior(getGrandArchiveDsl(), c);
        return b.element === 'ARCANE' && (b.classes ?? []).includes('MAGE') && (b.subtypes ?? []).includes('SPELL');
    }).length;
}

/** Lorraine Crux Knight: her attacks get +1 POWER per regalia weapon in your
 *  banishment — a `calculatePower` fold on the champion (see calculatePower). */
export function cruxKnightAttackBonus(state: GAState, champ: GACardInstance): number {
    const pid = controllerOf(state, champ);
    return pid ? regaliaWeaponsInBanishment(state, pid) : 0;
}

/** Rai Storm Seer: +1 level per arcane Mage Spell in your banishment — a
 *  `calculateLevel` fold on the champion. (Reads a zone count, not the champion's
 *  own level, so there is no self-referential fold loop.) */
export function stormSeerLevelBonus(state: GAState, champ: GACardInstance): number {
    const pid = controllerOf(state, champ);
    return pid ? arcaneMageSpellsInBanishment(state, pid) : 0;
}

/** An ALLY's BASE life: printed life plus its buff counters. Champions use the
 *  separate calculateLife (this pool never lands buff counters on a champion). */
export function calculateAllyLife(behavior: GACardDef, unit: GACardInstance): number | undefined {
    return behavior.life === undefined ? undefined : behavior.life + buffCount(unit);
}

/** An ally's EFFECTIVE life: its base life folded through any `calculateAllyLife`
 *  stat modifiers targeting it (Favorable Winds' +1 LIFE until end of turn) — the
 *  life analogue of `calculatePower`'s fold, and what the death SBA compares damage
 *  against. Undefined for a lifeless (non-ally) unit. */
export function effectiveAllyLife(state: GAState, unit: GACardInstance): number | undefined {
    const base = calculateAllyLife(getCardBehavior(getGrandArchiveDsl(), unit), unit);
    if (base === undefined) return undefined;
    return foldStatModifiers(getGrandArchiveDsl(), state, unit, base, 'calculateAllyLife');
}

/** A unit's current POWER. An ALLY is its printed power plus its buff counters. A
 *  CHAMPION has no printed power — its attack power is the combined EFFECTIVE power
 *  of the attack cards in its intent (each printed power plus any conditional
 *  `powerBonus`, e.g. Opening Cut's +2 / Wind Cutter's +1). 0 on defense, since
 *  intent is only filled to attack. */
export function calculatePower(state: GAState, unit: GACardInstance): number {
    const behavior = getCardBehavior(getGrandArchiveDsl(), unit);
    if (behavior.type === 'champion') {
        const pid = findEntity(state, unit.id)?.playerId;
        if (!pid) return 0;
        const intentSum = (state.fields.intent[pid] ?? []).reduce((sum, card) => {
            const b = getCardBehavior(getGrandArchiveDsl(), card);
            return sum + (b.power ?? 0) + (b.powerBonus?.(state, pid, b) ?? 0);
        }, 0);
        // Fold champion attack-power modifiers on top of the intent (Lorraine Crux
        // Knight's per-weapon bonus; Blademaster's temporary +2 in Wave 2d).
        return foldStatModifiers(getGrandArchiveDsl(), state, unit, intentSum, 'calculatePower');
    }
    // Allies: printed power + buff counters, then any targeted `calculatePower`
    // modifiers (Ornamental Greatsword's +1-until-EOT floating buff).
    return foldStatModifiers(getGrandArchiveDsl(), state, unit, (behavior.power ?? 0) + buffCount(unit), 'calculatePower');
}

/** Is a combat currently in progress? (The `combat` field holds the combat
 *  pseudo-entity while one is live — the "in combat" flag and step machine.) */
export function combatInProgress(state: GAState): boolean {
    return state.fields.combat.length > 0;
}

/** The live combat pseudo-entity, or undefined. */
export function activeCombat(state: GAState): GACardInstance | undefined {
    return state.fields.combat[0];
}

/** The unit that may retaliate — the ATTACKED ally alone (RULES FIX 2026-07-04,
 *  user report: bystander allies were offered retaliation, and ally retaliation
 *  was offered when the CHAMPION was the target). Retaliation belongs to an
 *  awake ally that was declared the attack target: champion targets never
 *  retaliate (intercept is the champion-defense path — and an intercept
 *  redirect updates the combat target, making the interceptor retaliation-
 *  eligible here), rested targets can't, and no one else joins in. */
export function eligibleRetaliators(state: GAState, defenderId: string): GACardInstance[] {
    const combat = activeCombat(state);
    const targetId = combat?.counters?.target as string | undefined;
    if (!targetId) return [];
    const loc = findEntity(state, targetId);
    const target = loc?.entity as GACardInstance | undefined;
    if (!target || loc?.playerId !== defenderId || loc?.fieldName !== 'field') return [];
    if (getCardBehavior(getGrandArchiveDsl(), target).type !== 'ally') return [];
    if (target.counters?.rested) return [];
    if (calculatePower(state, target) <= 0) return [];
    return [target];
}

/** The defending player's awake allies with Intercept, available to redirect an
 *  attack aimed at their champion. Gated on the `intercept` keyword flag. */
export function interceptAllies(state: GAState, defenderId: string, targetId: string): GACardInstance[] {
    const target = findEntity(state, targetId)?.entity as GACardInstance | undefined;
    if (!target || getCardBehavior(getGrandArchiveDsl(), target).type !== 'champion') return [];
    return (state.fields.field[defenderId] ?? []).filter(u => {
        if (u.counters?.rested) return false;
        // Intercept may be printed or a [Class Bonus] grant (Crusader of Aesa,
        // Esteemed Knight) — the DEFENDER's champion is the one that must match.
        const b = effectiveBehavior(state, defenderId, getCardBehavior(getGrandArchiveDsl(), u));
        return b.intercept === true;
    });
}

/** Does this card have Floating Memory available to `playerId` right now? Either
 *  printed unconditionally (`floatingMemory`), or granted by [Class Bonus] when
 *  the player's champion shares the card's class (Ignite the Soul). Evaluated at
 *  payment time, so a class match gained/lost between turns is honored live. */
export function hasFloatingMemory(state: GAState, playerId: string, behavior: GACardDef): boolean {
    return effectiveBehavior(state, playerId, behavior).floatingMemory === true;
}

/**
 * Validates a memory-cost payment plan: the optional Floating-Memory
 * substitution (chosen graveyard cards, declared BEFORE the random banishes)
 * plus enough memory to cover the remainder at random. A memory cost of N is
 * paid by banishing N cards from memory AT RANDOM (verified CR); Floating Memory
 * lets specific graveyard cards each cover 1 of that N instead. Returns true or
 * a rejection reason.
 */
export function validateMemoryPayment(
    state: GAState,
    playerId: string,
    cost: number,
    floatingIds: unknown,
): true | string {
    const floating = Array.isArray(floatingIds) ? (floatingIds as string[]) : [];
    if (floating.length > cost) {
        return `Floating Memory chosen (${floating.length}) exceeds the memory cost (${cost}).`;
    }
    if (new Set(floating).size !== floating.length) {
        return 'A card cannot be used to pay a memory cost more than once.';
    }
    const graveyard = state.fields.graveyard[playerId] ?? [];
    const graveById = new Map(graveyard.map(c => [c.id, c]));
    for (const id of floating) {
        const card = graveById.get(id);
        if (!card) return `Floating Memory card '${id}' is not in ${playerId}'s graveyard.`;
        if (!hasFloatingMemory(state, playerId, getCardBehavior(getGrandArchiveDsl(), card))) {
            return `'${card.name ?? id}' does not have Floating Memory and can't pay a memory cost.`;
        }
    }
    const randomCount = cost - floating.length;
    const memory = state.fields.memory[playerId] ?? [];
    if (memory.length < randomCount) {
        return `Memory cost ${cost} needs ${randomCount} random banish(es), but memory holds only ${memory.length}.`;
    }
    return true;
}

/**
 * Validates a champion level-up (materializing the next lineage level onto the
 * current champion). The new champion must be exactly one level above the
 * current one; level 2+ champions additionally must share the current champion's
 * lineage (the "must be leveled from a previous level <Name> champion" clause).
 */
export function validateLevelUp(
    state: GAState,
    playerId: string,
    newChampion: GACardDef,
): true | string {
    const current = championOf(state, playerId);
    if (!current) return `${playerId} has no champion to level up.`;
    const currentBehavior = getCardBehavior(getGrandArchiveDsl(), current);
    const currentLevel = currentBehavior.level ?? 0;
    const newLevel = newChampion.level ?? 0;
    if (newLevel !== currentLevel + 1) {
        return `Can only level to exactly one level above the current champion (level ${currentLevel} → ${currentLevel + 1}, not ${newLevel}).`;
    }
    if (newLevel >= 2 && newChampion.lineage !== currentBehavior.lineage) {
        return `'${newChampion.name ?? newChampion.id}' must be leveled from a previous level '${newChampion.lineage}' champion.`;
    }
    return true;
}
