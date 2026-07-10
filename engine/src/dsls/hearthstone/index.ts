import { bindHearthstoneDsl, getHearthstoneDsl } from './dsl-ref.js';
import { GameState, GameAction, GameDefinition, SettleResult } from '../../engine/types.js';
import { createGameState, settleState, getCardBehavior, modifyEntityCounter, shuffle, addEffect, visibleToOwner, visibleToNone } from '../../engine/index.js';
import { modifyCounter, moveEntity } from './writes.js';
import { settleEffects, resolveReplacements, sweepGameOver, createSubmitChoiceAction, pendingChoice, registerEntityEffects, validateSingleDeck, hydrateDecks } from '../shared.js';
import { HSCounters, HSFields, HSCardDef, HSEntityDef, HSCardInstance } from './types.js';
import { HS_REPLACEMENTS, calculateHealth, calculateAttack, divineShieldEffect, OPENING_HAND_FIRST, OPENING_HAND_SECOND, HS_LIVE_FIELDS, startOfTurnActions } from './utils.js';
import { hearthstoneActions } from './actions.js';
import { hearthstoneCards } from './cards.js';
import { hearthstoneEntities } from './entities.js';

// Barrel: re-export the split pieces so `dsls/hearthstone/index.js` is the single
// public entry point (types, utility functions, and the card/action/entity maps).
export * from './types.js';
export * from './utils.js';
export * from './actions.js';
export * from './cards.js';
export * from './entities.js';
export * from './dsl-ref.js';

// ─── Hearthstone DSL ─────────────────────────────────────────────────────────

/** May this template appear in a decklist? Tokens, The Coin and choice
 *  templates may not. Game knowledge, exported for deck builders/validators. */
export function isDeckableHearthstoneCard(def: HSCardDef): boolean {
  return def.type !== 'choice'
    && !['the_coin', 'sheep', 'silver_hand_recruit'].includes(def.id);
}

/**
 * Deck-construction legality for one player's deck config — a plain module
 * export, not an engine hook (the engine has no deck concept; decks reach
 * onSetup as opaque setup input). One 'main' deck, exactly 30 cards, at most
 * 2 copies, only deckable templates. Hosts that accept player-supplied decks
 * call this at their boundary (`buildHearthstoneState({validateDecks:true})`);
 * synthetic test decks skip it, deliberately.
 */
export function validateHearthstoneDeck(decks: Record<string, string[]>): true | string {
  return validateSingleDeck(hearthstoneDsl, decks.main, {
    minSize: 30, maxSize: 30, maxCopies: 2,
    includable: isDeckableHearthstoneCard,
  });
}

export const hearthstoneDsl: GameDefinition<HSCounters, HSFields, HSCardDef, HSEntityDef> = {

  // ── Counter & Field Definitions ─────────────────────────────────────────────
  counters: [
    { id: "health",             name: "Hero Health",        type: "number",  initialValue: 30,   perPlayer: true  },
    { id: "armor",              name: "Hero Armor",         type: "number",  initialValue: 0,    perPlayer: true  },
    { id: "mana",               name: "Current Mana",       type: "number",  initialValue: 0,    perPlayer: true  },
    { id: "max_mana",           name: "Max Mana",           type: "number",  initialValue: 0,    perPlayer: true  },
    { id: "fatigue",            name: "Fatigue Damage",     type: "number",  initialValue: 0,    perPlayer: true  },
    { id: "active_player",      name: "Active Player",      type: "player",  initialValue: "", perPlayer: false },
    { id: "end_turn_requested", name: "End Turn Requested", type: "boolean", initialValue: false, perPlayer: false },
    { id: "game_over",          name: "Game Over",          type: "boolean", initialValue: false, perPlayer: false },
    { id: "winner",             name: "Winner",             type: "string",  initialValue: "",    perPlayer: false },
    { id: "hero_power",         name: "Hero Power",         type: "string",  initialValue: "",    perPlayer: true  },
    { id: "hero_power_used",    name: "Hero Power Used",    type: "boolean", initialValue: false, perPlayer: true  },
    { id: "hero_attacks_this_turn", name: "Hero Attacks",   type: "number",  initialValue: 0,     perPlayer: true  },
    { id: "hero_frozen",        name: "Hero Frozen",        type: "boolean", initialValue: false, perPlayer: true  },
    { id: "hero_frozen_this_turn", name: "Hero Frozen This Turn", type: "boolean", initialValue: false, perPlayer: true },
    { id: "entity_seq",         name: "Entity Sequence",    type: "number",  initialValue: 0,     perPlayer: false },
  ],
  fields: [
    { id: "deck",        name: "Deck",                   isOrdered: true,  perPlayer: true, visibility: visibleToNone },
    { id: "hand",        name: "Hand",                   isOrdered: false, perPlayer: true, visibility: visibleToOwner },
    { id: "battlefield", name: "Battlefield",            isOrdered: true,  perPlayer: true  },
    { id: "graveyard",   name: "Graveyard (Destroyed)",  isOrdered: true,  perPlayer: true  },
    { id: "removed",     name: "Removed From Play",      isOrdered: false, perPlayer: true  },
    { id: "weapon",      name: "Hero Weapon",            isOrdered: false, perPlayer: true  },
    { id: "hero_power",  name: "Hero Power",             isOrdered: false, perPlayer: true  },
    { id: "secret_zone", name: "Secrets",                isOrdered: true,  perPlayer: true, visibility: visibleToOwner },
    { id: "hero",        name: "Hero Character",         isOrdered: false, perPlayer: true  },
    { id: "pending_choices", name: "Pending Choices",    isOrdered: true,  perPlayer: false },
  ],

  // ── cardTypes: Prototype Registry ───────────────────────────────────────────
  // These define default behaviors for each card type. Individual card definitions
  // inherit via getCardBehavior (plain object spread) and may override any hook.

  cardTypes: {
    spell: {
      /**
       * Default spell resolvePlay: calls the card's resolveEffect hook (where the
       * actual spell logic lives), then moves the card to the graveyard.
       * Individual spells override resolveEffect, not resolvePlay.
       */
      resolvePlay: (state, instance, actingPlayerId, target) => {
        const actions: GameAction[] = [];
        const behavior = getCardBehavior(hearthstoneDsl, instance);
        if (behavior.resolveEffect) {
          actions.push(...behavior.resolveEffect(state, instance, actingPlayerId, target));
        }
        actions.push(moveEntity({ entityId: instance.id, toField: "graveyard", toPlayerId: actingPlayerId }));
        return actions;
      },
    },

    minion: {
      /**
       * Default minion resolvePlay: initializes mutable instance counters and
       * places the card on the battlefield. summoningSickness is cleared at the
       * start of the owning player's next turn.
       */
      resolvePlay: (state, instance, actingPlayerId, _target, position) => {
        const behavior = getCardBehavior(hearthstoneDsl, instance);
        const actions: GameAction[] = [
          modifyEntityCounter({ entityId: instance.id, counterKey: "damageTaken", operation: "set", value: 0 }),
          modifyEntityCounter({ entityId: instance.id, counterKey: "attacksThisTurn", operation: "set", value: 0 }),
          // Charge minions may attack immediately; others have summoning sickness.
          modifyEntityCounter({ entityId: instance.id, counterKey: "summoningSickness", operation: "set", value: behavior.charge !== true }),
        ];
        if (behavior.divineShield) {
          actions.push(addEffect(divineShieldEffect(instance.id, instance.entityId)));
        }
        // Auto-register any declared triggered abilities (mirrors the divine-shield
        // effect above). A triggered card needs no resolvePlay override — declaring
        // a `triggers` map is enough; fireTriggers/sweepEffects do the rest. HS
        // registers triggers only (no modifier policy — buffs come from battlecries).
        actions.push(...registerEntityEffects(instance.id, instance.entityId, behavior));
        // The chosen board slot rides the move (minions may be summoned
        // between existing minions); omitted → append to the right.
        actions.push(moveEntity({
          entityId: instance.id, toField: "battlefield", toPlayerId: actingPlayerId,
          ...(position !== undefined ? { index: position } : {}),
        }));
        return actions;
      },

      /**
       * Gatekeeper for attacks: checks summoning sickness, attack count, and
       * a non-zero baseAttack. Individual minion cards may override this.
       */
      validateAttack: (state, attacker) => {
        if (!attacker.counters) return "This entity cannot attack.";
        if (attacker.counters.frozen) {
          return "This minion is frozen and cannot attack.";
        }
        if (attacker.counters.summoningSickness) {
          return "This minion has summoning sickness and cannot attack this turn.";
        }
        if (attacker.counters.attacksThisTurn > 0) {
          return "This minion has already attacked this turn.";
        }
        const currentAttack = calculateAttack(state, attacker);
        if (currentAttack <= 0) {
          return "This minion has 0 attack and cannot attack.";
        }
        return true;
      },
    },

    weapon: {
      /**
       * Equip a weapon: destroy any currently-equipped weapon, seed the durability
       * instance counter from the template, and move it to the `weapon` field.
       */
      resolvePlay: (state, instance, actingPlayerId, _target) => {
        const def = getCardBehavior(hearthstoneDsl, instance);
        const actions: GameAction[] = [];
        for (const w of state.fields.weapon[actingPlayerId] || []) {
          actions.push(moveEntity({ entityId: w.id, toField: "graveyard", toPlayerId: actingPlayerId }));
        }
        actions.push(modifyEntityCounter({ entityId: instance.id, counterKey: "durability", operation: "set", value: def.durability ?? 0 }));
        actions.push(moveEntity({ entityId: instance.id, toField: "weapon", toPlayerId: actingPlayerId }));
        return actions;
      },
    },
  },

  // ── Phase & Turn Definitions ────────────────────────────────────────────────
  phases: {
    start_of_turn: {
      id: "start_of_turn",
      name: "Start of Turn",
      shouldAdvance: () => true, // Auto-advance to main immediately
      onEnter: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>) =>
        startOfTurnActions(state),
    },
    main: {
      id: "main",
      name: "Main Phase",
      shouldAdvance: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>) =>
        state.counters.end_turn_requested === true,
      onEnter: (_state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>) => {
        return [
          modifyCounter({ counterId: 'end_turn_requested', operation: 'set', value: false })
        ];
      },
    },
    end_of_turn: {
      id: "end_of_turn",
      name: "End of Turn",
      shouldAdvance: () => true, // Auto-advance to next player's start_of_turn
      // Freeze thaw is handled at the owner's next start_of_turn (see start_of_turn),
      // reusing the loop that already resets summoning sickness / attacks-this-turn.
    },
  },
  turns: {
    standard_turn: {
      id: "standard_turn",
      name: "Standard Turn",
      phases: ["start_of_turn", "main", "end_of_turn"],
    },
  },
  gameActions: {
    ...hearthstoneActions,
    /** The shared answer action (see shared.ts createSubmitChoiceAction). */
    SUBMIT_CHOICE: createSubmitChoiceAction(getHearthstoneDsl),
  },

  cards: hearthstoneCards,

  entities: hearthstoneEntities,

  // ── onSetup ─────────────────────────────────────────────────────────────────

  // ── replaceAction — Replacement Effects ─────────────────────────────────────
  // Generic dispatch over `kind: 'replacement'` effects in state.effects: each one's
  // behavior (HS_REPLACEMENTS) decides whether it replaces the pending action, first
  // match (by effect order) wins. No per-card conditionals live here — a new
  // replacement effect is one entry in HS_REPLACEMENTS. Divine Shield is the only one.
  replaceAction: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) =>
    resolveReplacements(HS_REPLACEMENTS, state, action),

  // ── onStateSettled — State-Based Actions ────────────────────────────────────
  onStateSettled: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, recentActions: GameAction[]) => {
    // DSL-owned state-based actions, in order: sweep expired/dangling effects
    // (modifiers and triggers alike), fire event-keyed triggers off the actions
    // that just resolved, then destroy minions at or above lethal damage. All are
    // generic patterns from dsls/shared — no per-card logic lives here.
    const actions: GameAction[] = [
      // Liveness zones: an effect anchored to an entity that only survives in
      // the graveyard/removed zone is dangling and gets swept — no card-level
      // isExpired hook required for the common case (the Divine Shield /
      // Frothing Berserker leak class).
      //
      // KNOWN LATENT GAP (deferred, 2026-07): settleEffects fires event-keyed
      // triggers via fireTriggers, which FLATTENS all firings into one batch. If
      // two triggers controlled by the same player each "draw a card" in the same
      // instant, they resolve as siblings and both read the same deck top (net 1
      // draw, not 2) — independent simultaneous draws are a dependent sequence (the
      // simultaneity law). No current HS card triggers this: deathrattles run
      // synchronously via handleDeath (DESTROY_ENTITY), and the only multi-draw
      // (Arcane Intellect) is a single-source `count` CHAIN, which is correct.
      // WHEN a card with a simultaneous draw (or other ordered-resource) trigger is
      // added, switch this to collectTriggerFirings + a sequencing barrier (GA does
      // this by minting each firing onto its Effects Stack — see grand-archive/
      // effects.ts sequenceTriggerFirings; HS has no stack, so it needs a queue or
      // continuation barrier). See docs/grand-archive-plan.md, Wave 1 findings.
      ...settleEffects(hearthstoneDsl, state, recentActions, { liveFields: HS_LIVE_FIELDS }),
    ];

    for (const playerId of state.players) {
      const battlefield = state.fields.battlefield[playerId] || [];
      for (const minion of battlefield) {
        const def = hearthstoneDsl.cards?.[minion.entityId];
        if (!def) continue;
        const damageTaken = minion.counters?.damageTaken ?? 0;
        const maxHealth = calculateHealth(state, minion);
        if (damageTaken >= maxHealth) {
          actions.push({ type: "DESTROY_ENTITY", payload: { entityId: minion.id } });
        }
      }
    }

    // Win/loss: a hero at 0 health loses. The shared latch sets
    // game_over/winner exactly once so the sweep converges.
    actions.push(...sweepGameOver(state, state.players.filter(p => (state.counters.health[p] ?? 0) > 0)));
    return actions;
  },

  // The setup→play gate: turn 1 (mana ramp, the turn draw) does not begin
  // until both opening mulligans resolve — the engine holds the game at the
  // reserved 'setup' phase and starts the clock in the dispatch that answers
  // the last choice. Exactly the real ordering, owned by the lifecycle.
  setup: {
    onSetup: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, rawConfig?: Record<string, unknown>) => {
        // Bind the first-actor counter now that player ids exist — the
        // engine interprets no sentinels; turn order is DSL policy.
        state = { ...state, counters: { ...state.counters, active_player: state.players[0]! } };
        const setupConfig = rawConfig as Record<string, HSPlayerSetup> | undefined;
        const nextDeck = { ...state.fields.deck };
        // Hydrate each player's decklist (setup input → card instances) and
        // shuffle deterministically, threading the nonce so setup draws don't
        // collide with the game's first GENERATE_RANDOM.
        let nonce = state.nonce;
        const seed = state.seed;
        if (setupConfig) {
          state.players.forEach(playerId => {
            const deckLists = setupConfig[playerId]?.decks;
            if (deckLists?.main) {
              const hydrated = hydrateDecks(hearthstoneDsl, playerId, deckLists);
              const result = shuffle(seed, nonce, hydrated.main!);
              nextDeck[playerId] = result.shuffled;
              nonce = result.nonce;
            }
          });
        }

        const nextHero = { ...state.fields.hero };
        state.players.forEach(playerId => {
          nextHero[playerId] = [{
            id: `hero_${playerId}`,
            entityId: "hero",
            name: `Hero ${playerId}`,
          }];
        });

        // Deal opening hands: the player on the play draws 3, the player on the draw
        // draws 4 and receives The Coin. (This is separate from the start-of-turn draw.)
        const nextHand = { ...state.fields.hand };
        const firstPlayer = state.players[0];
        state.players.forEach(playerId => {
          const deck = nextDeck[playerId] || [];
          const handSize = playerId === firstPlayer ? OPENING_HAND_FIRST : OPENING_HAND_SECOND;
          const hand = [...(nextHand[playerId] || []), ...deck.slice(0, handSize)];
          nextDeck[playerId] = deck.slice(handSize);
          if (playerId !== firstPlayer) {
            hand.push({ id: `coin_${playerId}`, entityId: "the_coin", name: "The Coin", cost: 0, type: "spell" });
          }
          nextHand[playerId] = hand;
        });

        // Assign each player's hero power from the same per-player setup input.
        const nextHeroPower = { ...state.counters.hero_power };
        if (setupConfig) {
          state.players.forEach(playerId => {
            const power = setupConfig[playerId]?.heroPower;
            if (power) nextHeroPower[playerId] = power;
          });
        }

        // Pregame decisions ride the shared pending-choice machinery: one
        // 'mulligan' choice per player. The choice freeze holds every player
        // action until both resolve. FIFO makes the answers sequential (players[0]
        // first) — a deviation from real HS's simultaneous mulligan, noted in the
        // spec along with the turn-draw ordering nuance.
        const nextChoices = [
          ...(state.fields.pending_choices || []),
          ...state.players.map(playerId => ({
            id: `mulligan_opening_${playerId}`,
            entityId: "mulligan",
            name: "Choose any cards to replace",
            type: "choice",
            counters: { chooser: playerId },
          } as unknown as HSCardInstance)),
        ];

        return {
          ...state,
          nonce,
          counters: {
            ...state.counters,
            hero_power: nextHeroPower,
          },
          fields: {
            ...state.fields,
            deck: nextDeck,
            hand: nextHand,
            hero: nextHero,
            pending_choices: nextChoices
          }
        };
    },
    shouldAdvance: (state) => pendingChoice(state) === null,
  },

  initialTurnId: "standard_turn",
};

bindHearthstoneDsl(hearthstoneDsl);

/** Per-player Hearthstone setup input — createGameState's opaque setupConfig
 *  argument, handed straight to `onSetup` (it never rides the state). Extend
 *  with class/starting-resource fields as needed. */
export interface HSPlayerSetup {
  /** Raw decklists (deck name → template ids); onSetup hydrates and shuffles. */
  decks?: Record<string, string[]>;
  /** Hero-power id: "fireblast" (Mage), "reinforce" (Paladin), etc. */
  heroPower?: string;
}

/**
 * Sets up a Hearthstone match: packages decklists + hero powers as per-player
 * setup input and returns the settled starting state + setup delta.
 *
 * All the game work — hydration, shuffling, dealing, hero-power assignment —
 * happens in the DSL's `onSetup` hook (which receives the config as a direct
 * argument); this function just packages the input. Setup config is the
 * engine's one opaque per-player init parameter; decks are as much its cargo
 * as hero picks.
 */
export function createHearthstoneGame(opts: {
  seed: string;
  decks: Record<string, string[]>;
  heroPowers?: Record<string, string>;
}): SettleResult<HSCounters, HSFields, HSCardDef, HSEntityDef> {
  return settleState(hearthstoneDsl, buildHearthstoneState(opts));
}

/**
 * The RAW (pre-settle) starting state for a Hearthstone match — what a match
 * HOST (src/session) feeds to its own `settleState` so it holds the true
 * pre/post pair for scrubbing per-seat setup journals. `createHearthstoneGame`
 * is this plus an immediate settle.
 */
export function buildHearthstoneState(opts: {
  seed: string;
  decks: Record<string, string[]>;
  heroPowers?: Record<string, string>;
  /** Enforce validateHearthstoneDeck at this host boundary (throw on illegal)
   *  — hosts accepting player-supplied decks turn this on; tests use
   *  synthetic decks freely. */
  validateDecks?: boolean;
}): GameState<HSCounters, HSFields, HSCardDef, HSEntityDef> {
  const { seed, decks, heroPowers = {} } = opts;

  const setupConfig: Record<string, HSPlayerSetup> = {};
  for (const [playerId, list] of Object.entries(decks)) {
    if (opts.validateDecks) {
      const verdict = validateHearthstoneDeck({ main: list });
      if (verdict !== true) throw new Error(`Illegal deck for ${playerId}: ${verdict}`);
    }
    setupConfig[playerId] = { decks: { main: list }, ...(heroPowers[playerId] ? { heroPower: heroPowers[playerId] } : {}) };
  }

  return createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(
    hearthstoneDsl, seed, Object.keys(decks).length, setupConfig,
  );
}
