import { GameState, GameAction, GameActionDefinition, RANDOM_RESULT_KEY } from "../../engine/types.js";
import { getHearthstoneDsl } from './dsl-ref.js';
import { HSCounters, HSFields, HSCardDef, HSEntityDef, HSCardInstance, HSEntityInstance } from "./types.js";
import { findEntity, getCardBehavior, getBehaviorByTemplateId, modifyEntityCounter, addEffect, generateRandom, internalOnly, shuffleField } from "../../engine/index.js";
import { modifyCounter, moveEntity, placeEntity } from './writes.js';
import { gameOverError, applyDamage, calculateAttack, heroAttackPower, healTarget, boltCandidates, divineShieldEffect, BoltScope, MAX_HAND_SIZE, MAX_BOARD_SIZE } from "./utils.js";
// The DSL is reached via the dsl-ref late-binding accessor (no module cycle).
// getHearthstoneDsl() throws if called before index.ts binds — so keep calls
// inside hooks, never at module top level.
import { drawTopCard, mintTokens, pendingChoiceError, registerEntityEffects } from '../shared.js';

type HState = GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>;

/** Every character (each player's hero + their battlefield minions) — the target
 *  universe the `enumerate` hooks offer; the action guards prune it to the legal
 *  ones (target validity, taunt, ownership). `owner` filters to one side. */
const characterIds = (state: HState, owner?: (playerId: string) => boolean): string[] => {
    const ids: string[] = [];
    for (const p of state.players) {
        if (owner && !owner(p)) continue;
        ids.push(`hero_${p}`, ...(state.fields.battlefield[p] || []).map(m => m.id));
    }
    return ids;
};

export const hearthstoneActions: Record<string, GameActionDefinition<HSCounters, HSFields, HSCardDef, HSEntityDef>> = {

    HEARTHSTONE_END_TURN: {
      id: "HEARTHSTONE_END_TURN",
      guard: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const over = gameOverError(state);
        if (over) return over;
        const frozen = pendingChoiceError(state);
        if (frozen) return frozen;
        if (action.playerId !== state.turnState.activePlayerId) {
          return `Player '${action.playerId}' is not the active player (current: '${state.turnState.activePlayerId}')`;
        }
        if (state.turnState.phaseId !== "main") {
          return `HEARTHSTONE_END_TURN can only be dispatched during the main phase (current: '${state.turnState.phaseId}')`;
        }
        return true;
      },
      enumerate: (_state, playerId) => [{ type: "HEARTHSTONE_END_TURN", playerId }],
      execute: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, _action: GameAction) => {
        return [
          modifyCounter({ counterId: 'end_turn_requested', operation: 'set', value: true })
        ];
      },
    },

    PLAY_CARD: {
      id: "PLAY_CARD",
      guard: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const over = gameOverError(state);
        if (over) return over;
        const frozen = pendingChoiceError(state);
        if (frozen) return frozen;
        if (!action.payload || typeof action.payload.cardId !== "string") {
          return "Invalid action payload. Must contain cardId (string).";
        }

        const actingPlayerId = action.playerId ?? state.turnState.activePlayerId!;
        if (actingPlayerId !== state.turnState.activePlayerId) {
          return `Player '${actingPlayerId}' is not the active player (current: '${state.turnState.activePlayerId}')`;
        }
        if (state.turnState.phaseId !== "main") {
          return `Cards can only be played during the main phase (current: '${state.turnState.phaseId}')`;
        }

        const cardId = action.payload.cardId;
        const hand = state.fields.hand[actingPlayerId] || [];
        const card = hand.find(c => c.id === cardId);
        if (!card) {
          return `Card '${cardId}' not found in player '${actingPlayerId}' hand.`;
        }

        const cardBehavior = getCardBehavior(getHearthstoneDsl(), card);

        const currentMana = state.counters.mana[actingPlayerId] ?? 0;
        if (currentMana < cardBehavior.cost) {
          return `Not enough mana to play '${cardBehavior.name}'. Cost is ${cardBehavior.cost}, but current mana is ${currentMana}.`;
        }

        // Board capacity: a minion cannot be played onto a full board. (Tokens are
        // separately capped in SUMMON_TOKEN, where an over-cap summon fizzles —
        // here the play itself is illegal, so it is rejected up front.)
        if (cardBehavior.type === "minion") {
          const board = state.fields.battlefield[actingPlayerId] || [];
          if (board.length >= MAX_BOARD_SIZE) {
            return `The board is full (max ${MAX_BOARD_SIZE} minions).`;
          }
          // Optional chosen board slot (play a minion BETWEEN others).
          const position = action.payload.position;
          if (position !== undefined) {
            if (typeof position !== "number" || !Number.isInteger(position)
              || position < 0 || position > board.length) {
              return `Invalid position ${position} — must be an integer between 0 and ${board.length}.`;
            }
          }
        }

        if (cardBehavior.validateTarget) {
          const targetId = action.payload.targetId;
          if (typeof targetId !== "string") {
            return `Card '${cardBehavior.name}' requires a target, but no targetId was provided.`;
          }
          const targetLoc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId);
          if (!targetLoc) {
            return `Target entity '${targetId}' not found.`;
          }
          const targetableResult = cardBehavior.validateTarget(state, targetLoc.entity, actingPlayerId);
          if (targetableResult !== true) {
            return typeof targetableResult === "string"
              ? targetableResult
              : `Target '${targetId}' is invalid for card '${cardBehavior.name}'.`;
          }
        }

        return true;
      },
      enumerate: (state, playerId) => {
        // Each hand card: a targeted card offers every character (validateTarget
        // prunes to the legal side); an untargeted card offers one no-target play.
        const out: GameAction[] = [];
        for (const card of state.fields.hand[playerId] || []) {
          const behavior = getCardBehavior(getHearthstoneDsl(), card);
          if (behavior.validateTarget) {
            for (const targetId of characterIds(state)) {
              out.push({ type: "PLAY_CARD", playerId, payload: { cardId: card.id, targetId } });
            }
          } else {
            out.push({ type: "PLAY_CARD", playerId, payload: { cardId: card.id } });
          }
        }
        return out;
      },
      execute: (
        state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
        action: GameAction
      ) => {
        const actingPlayerId = action.playerId ?? state.turnState.activePlayerId!;
        const cardId = action.payload!.cardId as string;
        const targetId = action.payload!.targetId as string | undefined;

        const hand = state.fields.hand[actingPlayerId] || [];
        const card = hand.find(c => c.id === cardId)!;

        const cardBehavior = getCardBehavior(getHearthstoneDsl(), card);

        const actions: GameAction[] = [
          modifyCounter({ counterId: "mana", playerId: actingPlayerId, operation: "add", value: -cardBehavior.cost })
        ];

        // 2. Resolve target
        let targetEntity: HSCardInstance | HSEntityInstance | undefined;
        if (targetId) {
          const targetLoc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId);
          if (targetLoc) {
            targetEntity = targetLoc.entity;
          }
        }

        // 3. Trigger card's resolvePlay (from card def or inherited from cardType)
        // resolvePlay will internally return MOVE_ENTITY to place the card
        if (cardBehavior.resolvePlay) {
          const position = action.payload!.position as number | undefined;
          actions.push(...cardBehavior.resolvePlay(state, card, actingPlayerId, targetEntity, position));
        }
        return actions;
      },
    },

    DAMAGE_TARGET: {
      id: "DAMAGE_TARGET",
      guard: (state, action, context) => {
        const internal = internalOnly(state, action, context);
        if (internal !== true) return internal;
        if (
          !action.payload ||
          typeof action.payload.targetId !== "string" ||
          typeof action.payload.amount !== "number"
        ) {
          return "Invalid action payload. Must contain targetId (string) and amount (number).";
        }
        // Target existence is NOT checked here: a guard rejection fizzles the
        // whole action, `then` continuation included, which would truncate a
        // chained sequence (random bolts) when a target dies mid-chain. The
        // execute below skips the hit but keeps the chain alive.
        return true;
      },
      execute: (
        state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
        action: GameAction
      ) => {
        // DAMAGE_TARGET is the *request* — the replaceAction hook (Divine Shield,
        // future prevention) has already had its chance before we get here. If we
        // reach execution, the hit lands: promote it to a confirmed DAMAGE_DEALT,
        // carrying the source so triggers ("whenever THIS deals damage…") can key
        // on it. Amount 0 produces nothing (but still fires any continuation).
        const targetId = action.payload!.targetId as string;
        const amount = action.payload!.amount as number;
        const sourceId = action.payload!.sourceId as string | undefined;
        // `then`: a continuation that must run *after* this hit fully resolves —
        // used to strictly order chained damage (random bolts). We forward it onto
        // DAMAGE_DEALT (which enqueues it after the pool change lands); if the hit
        // is instead prevented, replaceAction re-appends it so the chain survives.
        const then = action.payload!.then as GameAction | undefined;
        // A vanished target (killed earlier in this batch) makes the hit a
        // no-op — but the continuation still runs, so chains survive races.
        if (amount <= 0 || !findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId)) {
          return then ? [then] : [];
        }
        return [{ type: "DAMAGE_DEALT", payload: { targetId, amount, ...(sourceId !== undefined ? { sourceId } : {}), ...(then !== undefined ? { then } : {}) } }];
      },
    },

    /**
     * DAMAGE_DEALT — the confirmed hit. Emitted by DAMAGE_TARGET once prevention/
     * replacement has passed, it (a) applies the damage to the target's pools via
     * applyDamage and (b) is the canonical event triggered abilities observe
     * ("whenever a character takes damage", "…damage from THIS source"). Carries
     * `{ sourceId?, targetId, amount }`. Internal-only.
     */
    DAMAGE_DEALT: {
      id: "DAMAGE_DEALT",
      guard: internalOnly,
      execute: (
        state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
        action: GameAction
      ) => {
        const targetId = action.payload!.targetId as string;
        const amount = action.payload!.amount as number;
        const then = action.payload!.then as GameAction | undefined;
        const applied = applyDamage(getHearthstoneDsl(), state, targetId, amount);
        // applyDamage returns only engine counter-pokes (applied immediately by
        // their reducers, enqueuing nothing further), so a `then` queued right
        // after them runs with the damage already reflected in state. This is what
        // lets the random-bolt chain re-roll on up-to-date health.
        return then ? [...applied, then] : applied;
      },
    },

    /**
     * FREEZE_TARGET — freezes a character (it cannot attack until it thaws). Works
     * on a minion (per-instance `frozen`/`frozenThisTurn` counters) or a hero
     * (per-player `hero_frozen`/`hero_frozen_this_turn` counters). The `*_this_turn`
     * flag is set unconditionally: the start_of_turn thaw uses it to skip the freeze's
     * first start-of-turn (its frozen turn) and thaw on the next. Internal-only.
     */
    FREEZE_TARGET: {
      id: "FREEZE_TARGET",
      guard: internalOnly,
      execute: (
        state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
        action: GameAction
      ) => {
        const targetId = action.payload!.targetId as string;
        const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId);
        if (!loc) return [];
        if (loc.fieldName === "battlefield") {
          return [
            modifyEntityCounter({ entityId: targetId, counterKey: "frozen", operation: "set", value: true }),
            modifyEntityCounter({ entityId: targetId, counterKey: "frozenThisTurn", operation: "set", value: true }),
          ];
        }
        if (loc.fieldName === "hero" && loc.playerId) {
          return [
            modifyCounter({ counterId: "hero_frozen", playerId: loc.playerId, operation: "set", value: true }),
            modifyCounter({ counterId: "hero_frozen_this_turn", playerId: loc.playerId, operation: "set", value: true }),
          ];
        }
        return [];
      },
    },

    /**
     * DRAW_CARD
     * Draws the top card of a player's deck into their hand. On an empty deck the
     * player instead takes escalating fatigue damage (1, 2, 3, … per attempted
     * draw). A hand already at the 10-card cap burns the drawn card (it goes
     * straight to the graveyard). Internal-only: enqueued by turn start and card
     * effects (e.g. Arcane Intellect), never dispatched by a player.
     *
     * payload: { playerId }
     */
    DRAW_CARD: {
      id: "DRAW_CARD",
      guard: internalOnly,
      execute: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const { playerId } = action.payload as { playerId: string };
        // "Draw N" is a continuation CHAIN, never N sibling draws — siblings all
        // read the same top card and the same fatigue counter (the simultaneity
        // law, spec §4.1; Arcane Intellect used to draw 1 of its 2). Each link
        // draws one card against the state the previous link already changed,
        // which also makes fatigue escalate correctly (N+1 then N+2).
        const count = (action.payload!.count as number | undefined) ?? 1;
        const actions = drawTopCard(state, playerId, {
          onEmpty: (pid) => {
            const nextFatigue = (state.counters.fatigue[pid] ?? 0) + 1;
            return [
              modifyCounter({ counterId: "fatigue", playerId: pid, operation: "set", value: nextFatigue }),
              { type: "DAMAGE_TARGET", payload: { targetId: `hero_${pid}`, amount: nextFatigue } },
            ];
          },
          maxHandSize: MAX_HAND_SIZE,
          // A burned card leaves the game — it never "died", so it goes to the
          // removed zone, not the graveyard (which future graveyard-count or
          // resurrection cards will read).
          overflowField: "removed",
        });
        if (count > 1) actions.push({ type: "DRAW_CARD", payload: { playerId, count: count - 1 } });
        return actions;
      },
    },

    /**
     * HEAL_TARGET — restores health to a hero or minion, capped appropriately
     * (see healTarget). Internal-only; enqueued by healing effects (Holy Light).
     * payload: { targetId, amount }
     */
    HEAL_TARGET: {
      id: "HEAL_TARGET",
      guard: internalOnly,
      execute: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const { targetId, amount } = action.payload as { targetId: string; amount: number };
        return healTarget(state, targetId, amount);
      },
    },

    /**
     * SUMMON_TOKEN — creates a fresh minion token and places it on a player's
     * battlefield via the engine's PLACE_ENTITY primitive (fizzles if the board
     * is full). Internal-only; used by hero powers (Reinforce) and transforms
     * (Polymorph). Folded onto the shared `mintTokens` spine (dsls/shared.ts) —
     * the single owner of the deterministic `token_<templateId>_<playerId>_<base>`
     * id scheme (minted from the monotonic `entity_seq` counter). HS summons one
     * token per dispatch, so it never needs the spine's `uniq` disambiguator.
     *
     * payload: { playerId, templateId }
     */
    SUMMON_TOKEN: {
      id: "SUMMON_TOKEN",
      guard: internalOnly,
      execute: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const { playerId, templateId } = action.payload as { playerId: string; templateId: string };
        const board = state.fields.battlefield[playerId] || [];
        if (board.length >= MAX_BOARD_SIZE) return [];

        const def = getBehaviorByTemplateId(getHearthstoneDsl(), templateId);
        return mintTokens(state, templateId, playerId, 1, (id) => {
          const token: HSCardInstance = {
            id,
            entityId: templateId,
            name: def.name,
            cost: def.cost,
            type: def.type,
            baseAttack: def.baseAttack ?? 0,
            baseHealth: def.baseHealth ?? 0,
            counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: def.charge !== true },
          };
          const actions: GameAction[] = [
            placeEntity({ entity: token as unknown as { id: string; entityId: string } & Record<string, unknown>, toField: "battlefield", toPlayerId: playerId }),
          ];
          if (def.divineShield) actions.push(addEffect(divineShieldEffect(token.id, token.entityId)));
          // A token enters play with everything its template declares — including
          // triggered abilities (mirrors the minion cardType's resolvePlay; a
          // token used to arrive with its `triggers` map silently inert).
          actions.push(...registerEntityEffects(token.id, token.entityId, def));
          return actions;
        });
      },
    },

    /**
     * USE_HERO_POWER — the active player's once-per-turn, 2-mana hero power. The
     * concrete effect is chosen by the player's `hero_power` counter:
     *   - "fireblast" (Mage): deal 1 damage to a chosen character.
     *   - "reinforce" (Paladin): summon a 1/1 Silver Hand Recruit.
     */
    USE_HERO_POWER: {
      id: "USE_HERO_POWER",
      guard: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const over = gameOverError(state);
        if (over) return over;
        const frozen = pendingChoiceError(state);
        if (frozen) return frozen;
        const pid = action.playerId ?? state.turnState.activePlayerId!;
        if (pid !== state.turnState.activePlayerId) return `Player '${pid}' is not the active player.`;
        if (state.turnState.phaseId !== "main") return "Hero power can only be used during the main phase.";
        if ((state.counters.mana[pid] ?? 0) < 2) return "Not enough mana to use hero power (costs 2).";
        if (state.counters.hero_power_used[pid]) return "Hero power already used this turn.";
        const power = state.counters.hero_power[pid];
        if (!power) return "This player has no hero power.";
        if (power === "fireblast") {
          const targetId = action.payload?.targetId;
          if (typeof targetId !== "string") return "Fireblast requires a target.";
          const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId);
          if (!loc || (loc.fieldName !== "hero" && loc.fieldName !== "battlefield")) {
            return "Fireblast must target a Hero or a Minion.";
          }
        }
        return true;
      },
      enumerate: (state, playerId) => {
        // Fireblast targets any character; untargeted powers (reinforce) take none.
        // Cost/used/no-power cases are left to the guard to reject.
        return state.counters.hero_power[playerId] === "fireblast"
          ? characterIds(state).map(targetId => ({ type: "USE_HERO_POWER", playerId, payload: { targetId } }))
          : [{ type: "USE_HERO_POWER", playerId, payload: {} }];
      },
      execute: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const pid = action.playerId ?? state.turnState.activePlayerId!;
        const power = state.counters.hero_power[pid];
        const actions: GameAction[] = [
          modifyCounter({ counterId: "mana", playerId: pid, operation: "add", value: -2 }),
          modifyCounter({ counterId: "hero_power_used", playerId: pid, operation: "set", value: true }),
        ];
        if (power === "fireblast") {
          actions.push({ type: "DAMAGE_TARGET", payload: { targetId: action.payload!.targetId as string, amount: 1 } });
        } else if (power === "reinforce") {
          actions.push({ type: "SUMMON_TOKEN", payload: { playerId: pid, templateId: "silver_hand_recruit" } });
        }
        return actions;
      },
    },

    /**
     * RANDOM_BOLT
     * Fires one bolt of a "deal N damage randomly split" effect (Arcane Missiles,
     * Mad Bomber). It selects the living candidate pool, then enqueues a
     * GENERATE_RANDOM roll whose result is handed to RESOLVE_RANDOM_BOLT. The
     * effect fizzles (chain stops) if `remaining` hits 0 or no candidates remain.
     *
     * payload: { remaining, amount, sourcePlayerId, scope, excludeId? }
     */
    RANDOM_BOLT: {
      id: "RANDOM_BOLT",
      guard: internalOnly,
      execute: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const { remaining, amount, sourcePlayerId, scope, excludeId } = action.payload as {
          remaining: number; amount: number; sourcePlayerId: string; scope: BoltScope; excludeId?: string;
        };
        if (remaining <= 0) return [];

        const candidates = boltCandidates(state, sourcePlayerId, scope, excludeId);
        if (candidates.length === 0) return [];

        return [generateRandom({
            spec: { mode: "int", min: 0, max: candidates.length - 1 },
            then: { type: "RESOLVE_RANDOM_BOLT", payload: { remaining, amount, sourcePlayerId, scope, excludeId } }
          })];
      },
    },

    /**
     * RESOLVE_RANDOM_BOLT
     * Applies one bolt to the rolled candidate, then chains the next RANDOM_BOLT.
     * The bolt routes through DAMAGE_TARGET (so it respects prevention like Divine
     * Shield and emits a real DAMAGE_DEALT event), carrying the *next* bolt as its
     * `then` continuation. Because the pipeline fires `then` only after the pool
     * change (or shield-pop) resolves, the chain stays strictly ordered — the next
     * bolt re-evaluates the living pool and cannot re-hit a target this bolt just
     * brought to lethal. The candidate list is recomputed identically to
     * RANDOM_BOLT (state is unchanged bar the nonce), so the injected index stays
     * in range.
     *
     * payload: { remaining, amount, sourcePlayerId, scope, excludeId?, _random }
     */
    RESOLVE_RANDOM_BOLT: {
      id: "RESOLVE_RANDOM_BOLT",
      guard: internalOnly,
      execute: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const { remaining, amount, sourcePlayerId, scope, excludeId } = action.payload as {
          remaining: number; amount: number; sourcePlayerId: string; scope: BoltScope; excludeId?: string;
        };
        const index = action.payload![RANDOM_RESULT_KEY] as number;

        const candidates = boltCandidates(state, sourcePlayerId, scope, excludeId);
        const targetId = candidates[index];
        if (targetId === undefined) return []; // pool emptied — effect fizzles

        return [
          // Route the bolt through DAMAGE_TARGET so it respects Divine Shield /
          // prevention and produces a DAMAGE_DEALT event, and hang the next bolt on
          // it as `then` so the chain only advances once this bolt's damage (or
          // shield-pop) has resolved. This keeps the "can't re-hit an already-lethal
          // target" ordering guarantee without bypassing the shield pipeline.
          {
            type: "DAMAGE_TARGET",
            payload: {
              targetId,
              amount,
              then: { type: "RANDOM_BOLT", payload: { remaining: remaining - 1, amount, sourcePlayerId, scope, excludeId } },
            },
          },
        ];
      },
    },

    /**
     * DISCARD_RANDOM_CARD
     * Moves one random card from a player's hand to the graveyard (e.g. Soulfire).
     * `excludeId` keeps the card currently being played out of its own discard
     * pool. The pool is recomputed here so the injected index maps to live hand.
     *
     * payload: { playerId, excludeId?, _random }
     */
    DISCARD_RANDOM_CARD: {
      id: "DISCARD_RANDOM_CARD",
      guard: internalOnly,
      execute: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const { playerId, excludeId } = action.payload as { playerId: string; excludeId?: string };
        const index = action.payload![RANDOM_RESULT_KEY] as number;

        const pool = (state.fields.hand[playerId] || []).filter(c => c.id !== excludeId);
        const card = pool[index];
        if (!card) return [];

        return [moveEntity({ entityId: card.id, toField: "graveyard", toPlayerId: playerId })];
      },
    },

    /**
     * DECLARE_ATTACK
     * A minion (or hero) on the active player's side declares an attack against
     * an enemy minion or hero. Both damage events are enqueued simultaneously —
     * neither resolves until both are in the queue — ensuring truly concurrent
     * combat resolution rather than sequential resolution.
     *
     * Death is not processed here. onStateSettled sweeps the board afterward
     * and enqueues DESTROY_ENTITY for any minion whose damageTaken meets its
     * modifier-aware calculateHealth (an aura can keep a wounded minion alive).
     */
    DECLARE_ATTACK: {
      id: "DECLARE_ATTACK",
      guard: (state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, action: GameAction) => {
        const over = gameOverError(state);
        if (over) return over;
        const frozen = pendingChoiceError(state);
        if (frozen) return frozen;
        if (
          !action.payload ||
          typeof action.payload.attackerId !== "string" ||
          typeof action.payload.defenderId !== "string"
        ) {
          return "Invalid payload. Must contain attackerId and defenderId (strings).";
        }

        const { attackerId, defenderId } = action.payload as { attackerId: string; defenderId: string };

        const actingPlayerId = action.playerId ?? state.turnState.activePlayerId;
        if (actingPlayerId !== state.turnState.activePlayerId) {
          return `Player '${actingPlayerId}' is not the active player (current: '${state.turnState.activePlayerId}')`;
        }

        if (state.turnState.phaseId !== "main") {
          return `Attacks can only be declared during the main phase (current: '${state.turnState.phaseId}')`;
        }

        // Validate attacker exists
        const attackerLoc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, attackerId);
        if (!attackerLoc) return `Attacker '${attackerId}' not found.`;

        // Validate the attacker belongs to the acting player
        if (attackerLoc.playerId !== actingPlayerId) {
          return "You can only attack with your own characters.";
        }

        // The attacker is either a minion on the battlefield or the hero (armed).
        if (attackerLoc.fieldName === "battlefield") {
          const attacker = attackerLoc.entity as HSCardInstance;
          const attackerBehavior = getCardBehavior(getHearthstoneDsl(), attacker);
          if (attackerBehavior.validateAttack) {
            const result = attackerBehavior.validateAttack(state, attacker, actingPlayerId ?? undefined);
            if (result !== true) return typeof result === 'string' ? result : 'Attack is not valid.';
          }
        } else if (attackerLoc.fieldName === "hero") {
          const pid = attackerLoc.playerId!;
          if (state.counters.hero_frozen[pid]) return "Your hero is frozen and cannot attack.";
          if (heroAttackPower(state, pid) <= 0) return "Your hero has no attack power.";
          if ((state.counters.hero_attacks_this_turn[pid] ?? 0) > 0) return "Your hero has already attacked this turn.";
        } else {
          return "Only a minion on the battlefield or your hero can declare an attack.";
        }

        // Validate defender exists and is a legal target (enemy battlefield or hero)
        const defenderLoc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, defenderId);
        if (!defenderLoc) return `Defender '${defenderId}' not found.`;
        if (defenderLoc.fieldName !== "battlefield" && defenderLoc.fieldName !== "hero") {
          return "Attack target must be an enemy minion on the battlefield or an enemy hero.";
        }

        // Cannot attack your own minions or hero
        if (defenderLoc.playerId === actingPlayerId) {
          return "Cannot attack your own minions or hero.";
        }

        // Taunt: while the defending side has a Taunt minion, only Taunt minions
        // are legal targets (the hero and non-Taunt minions are protected).
        const enemyBoard = state.fields.battlefield[defenderLoc.playerId ?? ""] || [];
        // NOTE: taunt is TEMPLATE-ONLY — read straight off the card definition.
        // A granted/removed Taunt ("gain Taunt until…") written against the
        // modifier system will silently not be seen here; when such a card
        // lands, fold a restriction-phase check over state.effects instead
        // (see the phases framing in the layering memory — a keyword earns a
        // registry hook only when it becomes grantable).
        const taunts = enemyBoard.filter(m => getCardBehavior(getHearthstoneDsl(), m).taunt);
        if (taunts.length > 0 && !taunts.some(t => t.id === defenderId)) {
          return "You must attack an enemy Taunt minion first.";
        }

        return true;
      },
      enumerate: (state, playerId) => {
        // Own characters × enemy characters. The guard prunes: sick/tapped
        // attackers, unarmed/frozen hero, taunt-protected defenders.
        const attackers = characterIds(state, p => p === playerId);
        const defenders = characterIds(state, p => p !== playerId);
        const out: GameAction[] = [];
        for (const attackerId of attackers) {
          for (const defenderId of defenders) {
            out.push({ type: "DECLARE_ATTACK", playerId, payload: { attackerId, defenderId } });
          }
        }
        return out;
      },
      execute: (
        state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
        action: GameAction
      ) => {
        const { attackerId, defenderId } = action.payload as { attackerId: string; defenderId: string };

        const attackerLoc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, attackerId)!;
        const defenderLoc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, defenderId)!;

        const actions: GameAction[] = [];
        let attackerPower: number;

        if (attackerLoc.fieldName === "hero") {
          // Hero attack: power comes from the weapon; mark the attack and spend
          // one durability (destroying the weapon when it reaches 0).
          const pid = attackerLoc.playerId!;
          attackerPower = heroAttackPower(state, pid);
          actions.push(modifyCounter({ counterId: "hero_attacks_this_turn", playerId: pid, operation: "add", value: 1 }));
          const weapon = (state.fields.weapon[pid] || [])[0];
          if (weapon) {
            const durability = weapon.counters?.durability ?? 0;
            actions.push(durability - 1 <= 0
              ? moveEntity({ entityId: weapon.id, toField: "graveyard", toPlayerId: pid })
              : modifyEntityCounter({ entityId: weapon.id, counterKey: "durability", operation: "add", value: -1 }));
          }
        } else {
          const attacker = attackerLoc.entity as HSCardInstance;
          attackerPower = calculateAttack(state, attacker);
          actions.push(modifyEntityCounter({ entityId: attackerId, counterKey: "attacksThisTurn", operation: "add", value: 1 }));
        }

        // Enqueue both damage events simultaneously — neither resolves yet.
        // This is the core of simultaneous combat: the defender is still alive
        // (has not been removed) when we determine it should deal damage back.
        // Each carries its dealer as sourceId so "whenever THIS deals damage"
        // triggers (Water Elemental's freeze) can attribute the hit.
        actions.push({
          type: "DAMAGE_TARGET",
          payload: { targetId: defenderId, amount: attackerPower, sourceId: attackerId },
        });

        // Defenders only deal damage back if they are minions (heroes don't retaliate)
        if (defenderLoc.fieldName === "battlefield") {
          const defenderCard = defenderLoc.entity as HSCardInstance;
          const defenderPower = calculateAttack(state, defenderCard);
          if (defenderPower > 0) {
            actions.push({
              type: "DAMAGE_TARGET",
              payload: { targetId: attackerId, amount: defenderPower, sourceId: defenderId },
            });
          }
        }

        return actions;
      },
    },

    /**
     * DESTROY_ENTITY
     * Removes an entity from the battlefield and places it in the graveyard.
     * After removal, calls the entity's handleDeath hook (if any) — the seam
     * for deathrattle-style effects (e.g. Leper Gnome). No current card uses
     * it; it is wired but exercised only by DESTROY_ENTITY itself.
     *
     * This action is enqueued by onStateSettled, never dispatched directly by
     * player input. The engine is not aware of WHY entities are destroyed —
     * that logic lives entirely in the DSL.
     */
    DESTROY_ENTITY: {
      id: "DESTROY_ENTITY",
      guard: (state, action, context) => {
        const internal = internalOnly(state, action, context);
        if (internal !== true) return internal;
        if (!action.payload || typeof action.payload.entityId !== "string") {
          return "Invalid payload. Must contain entityId (string).";
        }
        const targetId = action.payload.entityId as string;
        const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId);
        if (!loc) return `Entity '${targetId}' not found — already destroyed or invalid ID.`;
        if (loc.fieldName !== "battlefield") {
          return `Entity '${targetId}' is not on the battlefield (field: '${loc.fieldName}').`;
        }
        return true;
      },
      execute: (
        state: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>,
        action: GameAction
      ) => {
        const targetId = action.payload!.entityId as string;
        const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, targetId);
        if (!loc || !loc.playerId) return [];

        const actions: GameAction[] = [
          moveEntity({ entityId: targetId, toField: "graveyard", toPlayerId: loc.playerId })
        ];

        const targetCard = loc.entity as HSCardInstance;
        const behavior = getCardBehavior(getHearthstoneDsl(), targetCard);
        if (behavior.handleDeath) {
          actions.push(...behavior.handleDeath(state, targetCard));
        }
        return actions;
      },
    },
};
