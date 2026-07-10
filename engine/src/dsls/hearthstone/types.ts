import { GameState, GameAction, Effect, HydratedEntity } from '../../engine/types.js';
import type { InteractionShape } from '@cardinal/protocol';

// ─── Mutable Instance Counters ────────────────────────────────────────────────
// These live on the battlefield instance only — never on templates.
// Initialized by the minion cardType's resolvePlay when the card enters play.

export interface HSMinionCounters {
  damageTaken: number;
  attacksThisTurn: number;
  summoningSickness: boolean;
  /** Frozen: cannot attack. Thaws at the owner's next start_of_turn (see start_of_turn). */
  frozen?: boolean;
  /** True until this freeze has been carried through one of the owner's start_of_turns.
   *  The first start_of_turn after the freeze clears this flag (that turn is the frozen
   *  turn); the next start_of_turn thaws. Set unconditionally on freeze — start-of-turn
   *  checking naturally handles a mid-turn freeze (e.g. attacking into a Water Elemental),
   *  so no owner-vs-active distinction is needed at freeze time. */
  frozenThisTurn?: boolean;
  /** Remaining durability, on an equipped weapon instance (not a minion). */
  durability?: number;
}
// NOTE: Divine Shield is no longer an instance counter — it is a replacement
// effect (`kind: 'replacement'`, key 'divine_shield') in state.effects. See
// divineShieldEffect / HS_REPLACEMENTS in ./utils.ts.

// ─── Card & Entity Definition Interfaces ─────────────────────────────────────

export interface HSCardDef {
  id: string;
  name: string;
  cost: number;
  type: string;

  // ── Presentation (client-facing; the ENGINE never reads these) ─────────────
  /** Oracle/rules text shown on the card face. Behavior lives in the hooks
   *  below — this string is display truth only, kept next to the behavior it
   *  describes so the two can't drift apart silently. */
  text?: string;
  /** Tribe/race line (Beast, Murloc, Elemental, …). */
  race?: string;
  /** Art asset filename under src/dsls/hearthstone/assets/. Clients default to
   *  `<id>.jpg` by convention; set this only to share or override art. */
  art?: string;

  /** Choice-template hooks (type 'choice' entries; see shared.ts
   *  createSubmitChoiceAction): validate/resolve a pending choice's answer. */
  validateAnswer?: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, choice: HSCardInstance, answer: unknown, chooserId: string) => true | string;
  resolveChoice?: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, choice: HSCardInstance, answer: unknown, chooserId: string) => GameAction[];
  /** Candidate answer payloads for this choice template (enumeration counterpart
   *  of validateAnswer, which stays the authority; see shared.ts). */
  enumerateAnswers?: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, choice: HSCardInstance, chooserId: string) => unknown[];
  /** Concurrent choice templates may be answered from anywhere in the pending
   *  queue (simultaneous decisions); default is strict FIFO. */
  concurrent?: boolean;
  /** Choice-template only — the INTERACTION SHAPE of this choice's answer space,
   *  from the closed protocol vocabulary (@cardinal/protocol). Inert engine data:
   *  clients render one widget per shape; conformance proves totality + honesty.
   *  Hearthstone has a single choice (mulligan), so it is declared inline. */
  answerShape?: InteractionShape;

  // Static stats (on template; never mutate these)
  baseHealth?: number;
  baseAttack?: number;
  /** Weapon durability (on a weapon template); seeds the instance counter on equip. */
  durability?: number;

  // Static keywords (on template). `divineShield` seeds a divine_shield
  // replacement effect at summon; taunt/charge are read live from the merged behavior.
  /** Can attack the turn it is played (skips summoning sickness). */
  charge?: boolean;
  /** Enemies must attack this minion before the hero or other minions. */
  taunt?: boolean;
  /** Enters play with a Divine Shield (a divine_shield replacement effect in state.effects). */
  divineShield?: boolean;

  // Mutable runtime state — undefined on templates/hand/deck,
  // initialized to HSMinionCounters when a minion enters the battlefield.
  counters?: HSMinionCounters;

  // ── Lifecycle hooks (strict prefix taxonomy) ────────────────────────────────
  /** Gatekeeper: validates a play target. Returns true or an error string. */
  validateTarget?: (
    state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
    target: HSCardInstance | HSEntityInstance,
    actingPlayerId: string
  ) => boolean | string;

  /** Gatekeeper: validates whether this minion may declare an attack. */
  validateAttack?: (
    state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
    attacker: HSCardInstance,
    actingPlayerId?: string
  ) => boolean | string;

  /**
   * Executor: handles full card resolution — placement, effect delivery, and
   * any final housekeeping. Called by PLAY_CARD after mana is deducted and the
   * card is removed from the hand. Placement destination is the responsibility
   * of this hook (or the cardType default). `position` is the player's chosen
   * board index (PLAY_CARD payload; minions may be summoned between existing
   * minions) — omitted → append to the right, the classic default.
   */
  resolvePlay?: (
    state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
    instance: HSCardInstance,
    actingPlayerId: string,
    target: HSCardInstance | HSEntityInstance | undefined,
    position?: number
  ) => GameAction[];

  /**
   * Executor: the card-specific effect for a spell. Called by the spell
   * cardType's resolvePlay default before placing the card in the graveyard.
   * Override this on individual spells instead of overriding resolvePlay.
   */
  resolveEffect?: (
    state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
    instance: HSCardInstance,
    actingPlayerId: string,
    target: HSCardInstance | HSEntityInstance | undefined
  ) => GameAction[];

  /**
   * Interceptor: replaces or modifies how incoming damage is applied.
   * For normal minions, applyDamage increments damageTaken directly — this hook
   * is only for card-specific application overrides. (Prevention like Divine
   * Shield does NOT live here; it is a replacement effect at the DAMAGE_TARGET
   * stage, before application.)
   */
  interceptDamage?: (
    state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
    instance: HSCardInstance,
    amount: number
  ) => GameAction[];

  /**
   * Event listener: fires when this card is destroyed (DESTROY_ENTITY).
   * Pushes new intents to the queue — never mutates state directly.
   */
  handleDeath?: (
    state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
    instance: HSCardInstance
  ) => GameAction[];

  modifiers?: Record<string, {
    matchTarget?: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, source: HSCardInstance, target: HSCardInstance) => boolean;
    isExpired?: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, effect: Effect) => boolean;
    calculateAttack?: (base: number, state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, target: HSCardInstance) => number;
    calculateHealth?: (base: number, state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, target: HSCardInstance) => number;
  }>;

  /**
   * Declarative triggered abilities. Each entry is auto-registered into the
   * shared `state.effects` store (as an effect of kind 'trigger') when the minion
   * enters the battlefield (see the minion cardType's resolvePlay) and interpreted
   * by `fireTriggers`/`sweepEffects` from `onStateSettled`. `on` pre-filters the
   * action stream; `handle` runs once per matching action and returns intents.
   */
  triggers?: Record<string, {
    on?: string | string[];
    handle?: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, self: HSCardInstance, action: GameAction, index: number) => GameAction[];
    isExpired?: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, effect: Effect) => boolean;
  }>;
}

export interface HSEntityDef {
  id: string;
  name: string;
  /** Interceptor: handles incoming damage to a hero (armor + health reduction). */
  interceptDamage?: (
    state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
    instance: HSEntityInstance,
    amount: number
  ) => GameAction[];
}

export type HSCardInstance = HydratedEntity<HSCardDef>;
export type HSEntityInstance = HydratedEntity<HSEntityDef>;

// ─── Counter & Field Types ────────────────────────────────────────────────────

export interface HSCounters {
  health: Record<string, number>;
  armor: Record<string, number>;
  mana: Record<string, number>;
  max_mana: Record<string, number>;
  fatigue: Record<string, number>;
  active_player: string | null;
  end_turn_requested: boolean;
  /** Set once a hero reaches 0 health; freezes further play. */
  game_over: boolean;
  /** Winning playerId, "draw" if simultaneous lethal, or "" while ongoing. */
  winner: string;
  /** Each player's hero-power id ("fireblast", "reinforce", or "" for none). */
  hero_power: Record<string, string>;
  /** Whether each player has used their hero power this turn. */
  hero_power_used: Record<string, boolean>;
  /** Times each player's hero has attacked this turn (weapon attacks). */
  hero_attacks_this_turn: Record<string, number>;
  /** Whether each player's hero is frozen (cannot attack until it thaws). */
  hero_frozen: Record<string, boolean>;
  /** Freeze not yet spent a full turn — see the frozen-thaw note on start_of_turn. */
  hero_frozen_this_turn: Record<string, boolean>;
  /** Monotonic id source: summoned-token ids and effect instanceIds are minted
   *  from it. Never decremented, so minted ids are never reused (an id minted
   *  from `state.effects.length` could collide after a sweep shrank the store). */
  entity_seq: number;
}

export interface HSFields {
  deck: Record<string, HSCardInstance[]>;
  hand: Record<string, HSCardInstance[]>;
  battlefield: Record<string, HSCardInstance[]>;
  graveyard: Record<string, HSCardInstance[]>;
  /** Removed-from-play zone: entities that left play without dying (e.g. the
   *  original of a Polymorph). Distinct from the graveyard so it never counts as
   *  a death and is never resurrected. */
  removed: Record<string, HSCardInstance[]>;
  weapon: Record<string, HSCardInstance[]>;
  hero_power: Record<string, HSCardInstance[]>;
  secret_zone: Record<string, HSCardInstance[]>;
  hero: Record<string, HSEntityInstance[]>;
  /** The shared pending-choice pattern (see shared.ts): the FIFO head is the
   *  open decision; player-facing guards freeze on it. Opening mulligans are
   *  the first client. Global (not per-player): chooser rides the entity. */
  pending_choices: HSCardInstance[];
}

