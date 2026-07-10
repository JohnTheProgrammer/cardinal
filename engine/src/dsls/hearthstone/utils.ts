import { GameState, GameAction, GameDefinition, Effect } from '../../engine/types.js';
import { HSCounters, HSFields, HSCardDef, HSEntityDef, HSCardInstance, HSEntityInstance } from './types.js';
import { getHearthstoneDsl } from './dsl-ref.js';
import { findEntity, getCardBehavior, modifyEntityCounter, removeEffect, addModifier } from '../../engine/index.js';
import { modifyCounter } from './writes.js';
import { ReplacementBehavior, foldStatModifiers } from '../shared.js';
// The DSL is reached via the dsl-ref late-binding accessor (no module cycle).
// getHearthstoneDsl() throws if called before index.ts binds — so keep calls
// inside hooks, never at module top level.

export const MAX_HAND_SIZE = 10;

/** Hearthstone board cap. Summons that would exceed it simply fizzle. */
export const MAX_BOARD_SIZE = 7;

/** Opening-hand sizes: the player on the play draws 3, the player on the draw 4 (+ The Coin). */
export const OPENING_HAND_FIRST = 3;
export const OPENING_HAND_SECOND = 4;

/** Game-over guard prefix — promoted to dsls/shared.ts (identical in MTG). */
export { gameOverError } from '../shared.js';

/** The zones where an entity counts as IN PLAY for effect lifetimes: an effect
 *  anchored to an entity that only survives elsewhere (graveyard, removed) is
 *  dangling — see EffectLifecycleOptions in dsls/shared.ts. */
export const HS_LIVE_FIELDS = ['battlefield', 'hero', 'weapon', 'hero_power', 'secret_zone'];

// ─── Value Calculation Utilities (DSL level) ──────────────────────────────────

// Stat calculation delegates to the shared modifier fold (`foldStatModifiers` in
// dsls/shared.ts — promoted there once MTG became its second consumer). The hooks
// ('calculateAttack'/'calculateHealth') are Hearthstone's stat vocabulary; the
// fold (targeted buffs + matchTarget auras, ordered by layer) is the shared part.

export function calculateAttack(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  cardInstance: HSCardInstance
): number {
  const base = getCardBehavior(getHearthstoneDsl(), cardInstance).baseAttack ?? 0;
  // The fold no longer clamps (consumers own their floors): attack is never negative.
  return Math.max(0, foldStatModifiers(getHearthstoneDsl(), state, cardInstance, base, 'calculateAttack'));
}

export function calculateHealth(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  cardInstance: HSCardInstance
): number {
  const base = getCardBehavior(getHearthstoneDsl(), cardInstance).baseHealth ?? 0;
  return Math.max(0, foldStatModifiers(getHearthstoneDsl(), state, cardInstance, base, 'calculateHealth'));
}

/** A hero's attack this turn — the attack of its equipped weapon, or 0 if none. */
export function heroAttackPower(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  playerId: string
): number {
  const weapon = (state.fields.weapon[playerId] || [])[0];
  return weapon ? calculateAttack(state, weapon) : 0;
}

// ─── Damage application ───────────────────────────────────────────────────────

/**
 * Applies *confirmed* damage to a target's health pools — the state change behind
 * a DAMAGE_DEALT event. Prevention (Divine Shield) has already happened upstream
 * at the DAMAGE_TARGET stage via the replaceAction hook, so this only routes the
 * damage: heroes spend armor then health (HSEntityDef.interceptDamage); minions
 * accrue `damageTaken` (the residue Frothing and the death sweep read). Death is
 * NOT processed here — onStateSettled handles it after the batch settles, so
 * simultaneous combat is evaluated correctly.
 */
export function applyDamage(
  dsl: GameDefinition<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  targetId: string,
  amount: number
): GameAction[] {
  const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId);
  if (!loc || amount <= 0) return [];

  const isHeroEntity = state.players.some(
    p => (state.fields.hero[p] || []).some(h => h.id === loc.entity.id)
  );

  if (isHeroEntity) {
    const targetPlayer = loc.entity as HSEntityInstance;
    const targetDef = dsl.entities?.[targetPlayer.entityId];
    if (targetDef?.interceptDamage) {
      return targetDef.interceptDamage(state, targetPlayer, amount);
    }
  } else {
    // Only a minion in play can take damage. A hit that resolves after its target
    // left play — e.g. the target died to an earlier action in the same settle
    // cycle and now sits in the graveyard, where findEntity still sees it —
    // fizzles rather than mutating a dead instance.
    if (loc.fieldName !== "battlefield") return [];

    const targetCard = loc.entity as HSCardInstance;
    const targetBehavior = getCardBehavior(getHearthstoneDsl(), targetCard);

    if (targetBehavior.interceptDamage) {
      // Custom, card-specific damage interception.
      return targetBehavior.interceptDamage(state, targetCard, amount);
    } else if (targetCard.counters) {
      // Standard minion: record damage; death is checked by onStateSettled.
      return [modifyEntityCounter({
          entityId: targetId,
          counterKey: "damageTaken",
          operation: "add",
          value: amount
        })];
    }
  }
  return [];
}

// ─── Divine Shield (a replacement effect) ─────────────────────────────────────

/**
 * Builds the Divine Shield replacement effect for a minion. Its presence in
 * `state.effects` *is* the minion's shield (there is no counter); the
 * `replaceAction` hook consumes it to absorb one instance of damage, and the
 * ADD_EFFECT/REMOVE_EFFECT deltas are what a client animates (shield on / pop).
 */
export function divineShieldEffect(minionId: string, templateId: string): { effect: Effect } {
  return {
    effect: {
      instanceId: `divine_shield_${minionId}`,
      sourceInstanceId: minionId,
      sourceTemplateId: templateId,
      kind: "replacement",
      key: "divine_shield",
      order: 0,
      targetId: minionId,
    },
  };
}

/** Whether a minion currently has a Divine Shield (a divine_shield replacement effect). */
export function hasDivineShield(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  minionId: string
): boolean {
  return (state.effects ?? []).some(e => e.kind === "replacement" && e.key === "divine_shield" && e.targetId === minionId);
}

// ─── Replacement-effect registry ──────────────────────────────────────────────
//
// Replacement behaviors for `kind: 'replacement'` effects, keyed by `Effect.key`.
// The `replaceAction` hook dispatches to these generically via `resolveReplacements`
// (no per-card conditionals) — a new replacement effect is one entry here. A
// registry rather than per-card behavior because replacement effects are
// disembodied: many different cards grant the same Divine Shield, so the logic
// can't live on any one card's definition. Only Divine Shield for now — Hearthstone
// is a deliberately small end-to-end test; other games lean on this far more, which
// is why the dispatch pattern is worth establishing with one entry. (This is NOT a
// general "keyword" registry: legality keywords like Taunt stay inline in guards,
// and Charge is just summon-time state — neither is a replacement.)
export const HS_REPLACEMENTS: Record<string, ReplacementBehavior<HSCounters, HSFields, HSCardDef, HSEntityDef>> = {
  // Divine Shield: absorb one instance of damage aimed at the shielded character.
  // Replaces that DAMAGE_TARGET with a shield-pop (REMOVE_EFFECT the client
  // animates); no DAMAGE_DEALT follows, so no damage and no on-damage trigger. A
  // `then` continuation on the prevented hit (e.g. the next random bolt) is
  // preserved so chained effects still advance.
  divine_shield: {
    replace: (_state, action, effect) => {
      if (action.type !== "DAMAGE_TARGET") return null;
      const targetId = action.payload?.targetId as string | undefined;
      const amount = action.payload?.amount as number | undefined;
      if (targetId !== effect.targetId || typeof amount !== "number" || amount <= 0) return null;
      const then = action.payload?.then as GameAction | undefined;
      return [removeEffect({ instanceId: effect.instanceId }), ...(then !== undefined ? [then] : [])];
    },
  },
};

/** Max hero health — healing a hero never exceeds this. */
export const HERO_MAX_HEALTH = 30;

/**
 * Restores health to a character. A hero's `health` counter rises but is capped
 * at {@link HERO_MAX_HEALTH}; a minion's `damageTaken` is reduced (floored at 0),
 * never granting extra health. Overhealing is silently wasted, as in Hearthstone.
 */
export function healTarget(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  targetId: string,
  amount: number
): GameAction[] {
  const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId);
  if (!loc || amount <= 0) return [];

  if (loc.fieldName === "hero" && loc.playerId) {
    const current = state.counters.health[loc.playerId] ?? 0;
    if (current <= 0) return []; // a dead hero cannot be healed
    return [modifyCounter({ counterId: "health", playerId: loc.playerId, operation: "set", value: Math.min(HERO_MAX_HEALTH, current + amount) })];
  }

  const minion = loc.entity as HSCardInstance;
  if (minion.counters) {
    const current = minion.counters.damageTaken ?? 0;
    return [modifyEntityCounter({ entityId: targetId, counterKey: "damageTaken", operation: "set", value: Math.max(0, current - amount) })];
  }
  return [];
}

// ─── Random Bolt Targeting (Arcane Missiles / Mad Bomber) ─────────────────────
//
// "Deal N damage randomly split" effects fire one 1-damage bolt at a time, each
// at a random *living* character, re-evaluated between bolts. A minion already
// dealt lethal damage by an earlier bolt is excluded from later ones — even
// before onStateSettled removes it — by treating `damageTaken >= health` as
// dead. Heroes at 0 health are likewise excluded.

export type BoltScope = 'enemies' | 'all_others';

/**
 * Returns the ids of all characters (heroes + battlefield minions) that are a
 * legal, living target for a random bolt, in a deterministic order (players in
 * turn order, each player's hero before their minions). Callers pair this with a
 * `GENERATE_RANDOM` int roll in `[0, length - 1]` to pick one.
 */
export function boltCandidates(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  sourcePlayerId: string,
  scope: BoltScope,
  excludeId?: string
): string[] {
  const ids: string[] = [];
  for (const playerId of state.players) {
    const inScope = scope === 'all_others' || playerId !== sourcePlayerId;
    if (!inScope) continue;

    const hero = (state.fields.hero[playerId] || [])[0];
    if (hero && hero.id !== excludeId && (state.counters.health[playerId] ?? 0) > 0) {
      ids.push(hero.id);
    }

    for (const minion of state.fields.battlefield[playerId] || []) {
      if (minion.id === excludeId) continue;
      const damageTaken = minion.counters?.damageTaken ?? 0;
      if (damageTaken < calculateHealth(state, minion)) {
        ids.push(minion.id);
      }
    }
  }
  return ids;
}

// ─── Modifier & Hook Utilities (Hearthstone level) ───────────────────────────

export const expireTargetIfNotOnBattlefield = (
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  effect: Effect
): boolean => {
  const loc = findEntity(state, effect.targetId!);
  return !loc || loc.fieldName !== 'battlefield';
};

/** Expiry when the effect's source has left the battlefield — used by both auras
 *  (whose buff ends when the source leaves) and triggers (a minion in the
 *  graveyard/removed zone triggers nothing). One helper now that they share `Effect`. */
export const expireSourceIfNotOnBattlefield = (
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  effect: Effect
): boolean => {
  const loc = findEntity(state, effect.sourceInstanceId);
  return !loc || loc.fieldName !== 'battlefield';
};

export function resolvePlayWithModifier(
  modifierKey: string,
  layer: number = 20
): (
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  instance: HSCardInstance,
  actingPlayerId: string,
  target: HSCardInstance | HSEntityInstance | undefined
) => GameAction[] {
  return (state, instance, actingPlayerId, target) => {
    const actions: GameAction[] = [];
    const minionDefault = getHearthstoneDsl().cardTypes?.minion;
    if (minionDefault && minionDefault.resolvePlay) {
      actions.push(...minionDefault.resolvePlay(state, instance, actingPlayerId, target));
    }
    actions.push(addModifier({
        modifier: {
          instanceId: `${modifierKey}_${instance.id}`,
          sourceInstanceId: instance.id,
          sourceTemplateId: instance.entityId,
          modifierKey,
          layer
        }
      }));
    return actions;
  };
}

/**
 * Wraps the default minion summon with a battlecry — the effect that fires when
 * the minion is played (after it is placed on the battlefield). Mirrors the
 * hand-rolled pattern in Mad Bomber.
 */
export function minionWithBattlecry(
  battlecry: (
    state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
    instance: HSCardInstance,
    actingPlayerId: string,
    target: HSCardInstance | HSEntityInstance | undefined
  ) => GameAction[]
): NonNullable<HSCardDef["resolvePlay"]> {
  return (state, instance, actingPlayerId, target, position) => {
    const actions: GameAction[] = [];
    const minionDefault = getHearthstoneDsl().cardTypes?.minion;
    if (minionDefault?.resolvePlay) {
      actions.push(...minionDefault.resolvePlay(state, instance, actingPlayerId, target, position));
    }
    actions.push(...battlecry(state, instance, actingPlayerId, target));
    return actions;
  };
}

/** The opponent of `playerId` in a 2-player game, or undefined if none. */
export function opponentOf(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  playerId: string
): string | undefined {
  return state.players.find(p => p !== playerId);
}

/** validateTarget: any hero or minion is legal. */
export function targetIsHeroOrMinion(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  target: HSCardInstance | HSEntityInstance
): boolean | string {
  const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, target.id);
  if (!loc) return "Target not found";
  if (loc.fieldName !== "hero" && loc.fieldName !== "battlefield") {
    return "Must target a Hero or a Minion on the Battlefield.";
  }
  return true;
}

/** validateTarget: only a minion on the battlefield is legal. */
export function targetIsMinion(
  state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  target: HSCardInstance | HSEntityInstance
): boolean | string {
  const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, target.id);
  if (!loc) return "Target not found";
  if (loc.fieldName !== "battlefield") return "Must target a Minion on the Battlefield.";
  return true;
}

/**
 * Everything that happens when the active player's turn begins: activate,
 * ramp + refill mana, clear sickness / thaw / attack allowances, refresh the
 * hero power, and draw for the turn. Extracted from start_of_turn.onEnter so
 * the LAST opening-mulligan resolution can begin turn 1 itself — onEnter fires
 * during settleState, before any player could answer, so pregame it defers to
 * this being called from the choice resolution instead.
 */
export function startOfTurnActions(state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>): GameAction[] {
    const pId = state.turnState.activePlayerId!;
    const currentMax = state.counters.max_mana[pId] ?? 0;
    const nextMax = Math.min(10, currentMax + 1);

    const actions: GameAction[] = [
      modifyCounter({ counterId: 'active_player', operation: 'set', value: pId }),
      modifyCounter({ counterId: 'max_mana', playerId: pId, operation: 'set', value: nextMax }),
      modifyCounter({ counterId: 'mana', playerId: pId, operation: 'set', value: nextMax })
    ];

    // Clear summoning sickness, reset attacks, and thaw frozen minions for the
    // active player. Thaw rides this same loop (per the design: we already visit
    // every one of the owner's minions here). A frozen minion whose freeze hasn't
    // yet spent a start-of-turn (`frozenThisTurn`) stays frozen this turn and has
    // its flag cleared; on the *next* start-of-turn the flag is false, so it thaws.
    // This makes the minion miss exactly one of its own turns, whether it was
    // frozen on the opponent's turn or mid-turn (attacking into a Water Elemental).
    const battlefield = state.fields.battlefield[pId] || [];
    for (const minion of battlefield) {
      actions.push(modifyEntityCounter({ entityId: minion.id, counterKey: 'summoningSickness', operation: 'set', value: false }));
      actions.push(modifyEntityCounter({ entityId: minion.id, counterKey: 'attacksThisTurn', operation: 'set', value: 0 }));
      if (minion.counters?.frozen) {
        actions.push(minion.counters.frozenThisTurn
          ? modifyEntityCounter({ entityId: minion.id, counterKey: 'frozenThisTurn', operation: 'set', value: false })
          : modifyEntityCounter({ entityId: minion.id, counterKey: 'frozen', operation: 'set', value: false }));
      }
    }

    // Thaw the hero on the same schedule (hero freeze uses per-player counters).
    if (state.counters.hero_frozen[pId]) {
      actions.push(state.counters.hero_frozen_this_turn[pId]
        ? modifyCounter({ counterId: 'hero_frozen_this_turn', playerId: pId, operation: 'set', value: false })
        : modifyCounter({ counterId: 'hero_frozen', playerId: pId, operation: 'set', value: false }));
    }

    // Refresh the hero power and hero-attack allowance for the new active player.
    actions.push(modifyCounter({ counterId: 'hero_power_used', playerId: pId, operation: 'set', value: false }));
    actions.push(modifyCounter({ counterId: 'hero_attacks_this_turn', playerId: pId, operation: 'set', value: 0 }));

    // Draw for the turn (fatigue if the deck is empty).
    actions.push({ type: "DRAW_CARD", payload: { playerId: pId } });
    return actions;
}
