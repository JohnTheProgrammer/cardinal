import { GameAction } from "../../engine/types.js";
import { getHearthstoneDsl } from './dsl-ref.js';
import { HSCounters, HSFields, HSCardDef, HSEntityDef } from "./types.js";
import { findEntity, addEffect, addModifier, generateRandom, ModifyEntityCounterPayload , shuffleField } from "../../engine/index.js";
import { modifyCounter, moveEntity } from './writes.js';
import { divineShieldEffect, hasDivineShield, resolvePlayWithModifier, minionWithBattlecry, opponentOf, expireTargetIfNotOnBattlefield, expireSourceIfNotOnBattlefield, targetIsHeroOrMinion, targetIsMinion  } from './utils.js';
// The DSL is reached via the dsl-ref late-binding accessor (no module cycle).
// getHearthstoneDsl() throws if called before index.ts binds — so keep calls
// inside hooks, never at module top level.

export const hearthstoneCards: Record<string, HSCardDef> = {
    /**
     * The opening decision — a shared pending choice (see shared.ts), seeded
     * per player by onSetup. Answer { replace: string[] }: the named cards are
     * shuffled back and the same number redrawn; an empty array keeps all.
     * The Coin is compensation, not a dealt card — irreplaceable.
     */
    mulligan: {
        id: "mulligan", name: "Choose any cards to replace", type: "choice", cost: 0,
        // Real HS mulligans are simultaneous: either player may answer first.
        concurrent: true,
        // Choose any subset of the opening hand to replace — a pick-n the server
        // also enumerates (every subset; ≤16 candidates). See @cardinal/protocol.
        answerShape: { kind: 'pick-n', answerKeys: ['replace'], min: 0, enumerable: true },
        validateAnswer: (state, _choice, answer, chooserId) => {
            const replace = (answer as { replace?: unknown } | undefined)?.replace;
            if (!Array.isArray(replace) || replace.some(id => typeof id !== "string")) {
                return "Answer must be { replace: string[] } (card instance ids; empty keeps all).";
            }
            if (new Set(replace).size !== replace.length) return "Duplicate card ids.";
            const hand = state.fields.hand[chooserId] || [];
            for (const id of replace as string[]) {
                const card = hand.find(c => c.id === id);
                if (!card) return `'${id}' is not in your hand.`;
                if (card.entityId === "the_coin") return "The Coin cannot be mulliganed away.";
            }
            return true;
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const replace = (answer as { replace: string[] }).replace;
            return [
                ...replace.map(id => moveEntity({ entityId: id, toField: "deck", toPlayerId: chooserId })),
                ...(replace.length > 0 ? [
                    shuffleField({ field: "deck", playerId: chooserId }),
                    { type: "DRAW_CARD", payload: { playerId: chooserId, count: replace.length } },
                ] : []),
            ];
        },
        // Enumerate EVERY subset of the hand as a candidate { replace } — opening
        // hands are ≤4 cards, so ≤16 candidates. validateAnswer prunes the ones
        // that name the Coin; availableActions returns the survivors.
        enumerateAnswers: (state, _choice, chooserId) => {
            const ids = (state.fields.hand[chooserId] || []).map(c => c.id);
            let subsets: string[][] = [[]];
            for (const id of ids) subsets = [...subsets, ...subsets.map(s => [...s, id])];
            return subsets.map(replace => ({ replace }));
        },
    },

    fireball: {
      id: "fireball",
      name: "Fireball",
      cost: 4,
      type: "spell",
      text: "Deal 6 damage.",
      validateTarget: (state, target) => {
        const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, target.id);
        if (!loc) return "Target not found";
        if (loc.fieldName !== "hero" && loc.fieldName !== "battlefield") {
          return "Fireball can only target a Hero or a Minion on the Battlefield.";
        }
        return true;
      },
      // Spells define resolveEffect; the spell cardType's resolvePlay calls it,
      // then moves the card to the graveyard automatically.
      resolveEffect: (_state, _instance, _actingPlayerId, target) => {
        if (target) {
          return [{ type: "DAMAGE_TARGET", payload: { targetId: target.id, amount: 6 } }];
        }
        return [];
      },
    },

    // Arcane Missiles: deal 3 damage split randomly among enemy characters,
    // one 1-damage bolt at a time (a bolt cannot land on a target an earlier
    // bolt already killed). Untargeted — no validateTarget.
    arcane_missile: {
      id: "arcane_missile",
      name: "Arcane Missile",
      cost: 1,
      type: "spell",
      text: "Deal 3 damage randomly split among all enemies.",
      resolveEffect: (_state, _instance, actingPlayerId) => [
        {
          type: "RANDOM_BOLT",
          payload: { remaining: 3, amount: 1, sourcePlayerId: actingPlayerId, scope: "enemies" }
        }
      ],
    },

    // Soulfire: deal 4 damage to the chosen target, then discard a random card
    // from your hand (a single random pick, expressed via an int roll).
    soulfire: {
      id: "soulfire",
      name: "Soulfire",
      cost: 0,
      type: "spell",
      text: "Deal 4 damage. Discard a random card.",
      validateTarget: (state, target) => {
        const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, target.id);
        if (!loc) return "Target not found";
        if (loc.fieldName !== "hero" && loc.fieldName !== "battlefield") {
          return "Soulfire can only target a Hero or a Minion on the Battlefield.";
        }
        return true;
      },
      resolveEffect: (state, instance, actingPlayerId, target) => {
        const actions: GameAction[] = [];
        if (target) {
          actions.push({ type: "DAMAGE_TARGET", payload: { targetId: target.id, amount: 4 } });
        }
        // Discard a random card from hand — the Soulfire itself is excluded,
        // as it is being played (and will move to the graveyard separately).
        const pool = (state.fields.hand[actingPlayerId] || []).filter(c => c.id !== instance.id);
        if (pool.length > 0) {
          actions.push(generateRandom({
              spec: { mode: "int", min: 0, max: pool.length - 1 },
              then: { type: "DISCARD_RANDOM_CARD", payload: { playerId: actingPlayerId, excludeId: instance.id } }
            }));
        }
        return actions;
      },
    },

    // Mad Bomber: Battlecry — deal 3 damage randomly split among all OTHER
    // characters (friendly or enemy), one bolt at a time, excluding itself.
    mad_bomber: {
      id: "mad_bomber",
      name: "Mad Bomber",
      cost: 2,
      type: "minion",
      text: "Battlecry: Deal 3 damage randomly split between all other characters.",
      baseHealth: 2,
      baseAttack: 3,
      resolvePlay: (state, instance, actingPlayerId, target) => {
        const actions: GameAction[] = [];
        const minionDefault = getHearthstoneDsl().cardTypes?.minion;
        if (minionDefault?.resolvePlay) {
          actions.push(...minionDefault.resolvePlay(state, instance, actingPlayerId, target));
        }
        actions.push({
          type: "RANDOM_BOLT",
          payload: { remaining: 3, amount: 1, sourcePlayerId: actingPlayerId, scope: "all_others", excludeId: instance.id }
        });
        return actions;
      },
    },

    wisp: {
      id: "wisp",
      name: "Wisp",
      cost: 0,
      type: "minion",
      baseHealth: 1,
      baseAttack: 1,
    },

    river_crocolisk: {
      id: "river_crocolisk",
      name: "River Crocolisk",
      cost: 2,
      type: "minion",
      race: "Beast",
      baseHealth: 3,
      baseAttack: 2,
    },

    blessing_of_might: {
      id: "blessing_of_might",
      name: "Blessing of Might",
      cost: 1,
      type: "spell",
      text: "Give a minion +3 Attack.",
      validateTarget: (state, target) => {
        const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, target.id);
        if (!loc) return "Target not found";
        if (loc.fieldName !== "battlefield") {
          return "Blessing of Might can only target a Minion on the Battlefield.";
        }
        return true;
      },
      resolveEffect: (state, instance, actingPlayerId, target) => {
        if (target) {
          // Mint the id from the monotonic entity_seq (never reused), NOT from
          // effects.length — the store shrinks on sweeps, so length-based ids can
          // collide with a live effect and REMOVE_EFFECT would then eat both.
          return [
            addModifier({
              modifier: {
                instanceId: `blessing_of_might_${target.id}_${state.counters.entity_seq ?? 0}`,
                sourceInstanceId: instance.id,
                sourceTemplateId: "blessing_of_might",
                modifierKey: "blessing_of_might_buff",
                layer: 20, // ADD
                targetId: target.id
              }
            }),
            modifyCounter({ counterId: "entity_seq", operation: "add", value: 1 }),
          ];
        }
        return [];
      },
      modifiers: {
        blessing_of_might_buff: {
          calculateAttack: (base) => base + 3,
          isExpired: expireTargetIfNotOnBattlefield
        }
      }
    },

    raid_leader: {
      id: "raid_leader",
      name: "Raid Leader",
      cost: 3,
      type: "minion",
      text: "Your other minions have +1 Attack.",
      baseHealth: 2,
      baseAttack: 2,
      resolvePlay: resolvePlayWithModifier("raid_leader_aura"),
      modifiers: {
        raid_leader_aura: {
          matchTarget: (state, source, target) => {
            const sourceLoc = findEntity(state, source.id);
            const targetLoc = findEntity(state, target.id);
            if (!sourceLoc || !targetLoc) return false;
            if (sourceLoc.fieldName !== 'battlefield' || targetLoc.fieldName !== 'battlefield') return false;
            if (sourceLoc.playerId !== targetLoc.playerId) return false;
            return source.id !== target.id;
          },
          calculateAttack: (base) => base + 1,
          isExpired: expireSourceIfNotOnBattlefield
        }
      }
    },

    stormwind_champion: {
      id: "stormwind_champion",
      name: "Stormwind Champion",
      cost: 7,
      type: "minion",
      text: "Your other minions have +1/+1.",
      baseHealth: 6,
      baseAttack: 6,
      resolvePlay: resolvePlayWithModifier("stormwind_champion_aura"),
      modifiers: {
        stormwind_champion_aura: {
          matchTarget: (state, source, target) => {
            const sourceLoc = findEntity(state, source.id);
            const targetLoc = findEntity(state, target.id);
            if (!sourceLoc || !targetLoc) return false;
            if (sourceLoc.fieldName !== 'battlefield' || targetLoc.fieldName !== 'battlefield') return false;
            if (sourceLoc.playerId !== targetLoc.playerId) return false;
            return source.id !== target.id;
          },
          calculateAttack: (base) => base + 1,
          calculateHealth: (base) => base + 1,
          isExpired: expireSourceIfNotOnBattlefield
        }
      }
    },

    // ── Basic vanilla minions (stats only) ──────────────────────────────────
    murloc_raider:    { id: "murloc_raider",    name: "Murloc Raider",    cost: 1, type: "minion", baseAttack: 2, baseHealth: 1, race: "Murloc" },
    bloodfen_raptor:  { id: "bloodfen_raptor",  name: "Bloodfen Raptor",  cost: 2, type: "minion", baseAttack: 3, baseHealth: 2, race: "Beast" },
    oasis_snapjaw:    { id: "oasis_snapjaw",    name: "Oasis Snapjaw",    cost: 4, type: "minion", baseAttack: 2, baseHealth: 7, race: "Beast" },
    boulderfist_ogre: { id: "boulderfist_ogre", name: "Boulderfist Ogre", cost: 6, type: "minion", baseAttack: 6, baseHealth: 7 },
    /**
     * Event-keyed trigger test case: "Whenever a minion takes damage, gain +1
     * Attack." Declared purely as data — the `frothing_gain` trigger is
     * auto-registered on summon and fired by `fireTriggers` from onStateSettled;
     * no bespoke onStateSettled code. Each qualifying damage event adds one
     * permanent `frothing_stack` modifier targeting this instance (a stacking,
     * non-expiring, single-target buff — not an aura).
     */
    frothing_berserker: {
      id: "frothing_berserker", name: "Frothing Berserker", cost: 3, type: "minion", baseAttack: 2, baseHealth: 4,
      text: "Whenever a minion takes damage, gain +1 Attack.",
      triggers: {
        frothing_gain: {
          // Damage to a minion is applied as `damageTaken += n` (see applyDamage).
          // Keying on that residue — not on DAMAGE_TARGET — means a hit fully
          // absorbed by a Divine Shield (which is prevented before any damageTaken)
          // and healing (which uses `set`, not `add`) both correctly do NOT trigger.
          on: "MODIFY_ENTITY_COUNTER",
          isExpired: expireSourceIfNotOnBattlefield,
          handle: (state, self, action, index) => {
            const p = action.payload as unknown as ModifyEntityCounterPayload;
            if (p.counterKey !== "damageTaken" || p.operation !== "add" || (p.value as number) <= 0) return [];
            return [
              addModifier({
                modifier: {
                  // (entity_seq, index) is unique across and within a batch: every
                  // fire in one batch shares the same seq base but a distinct
                  // recent-action index, and seq is monotonic (bumped once per fire,
                  // below) so later batches never reuse a base — unlike the previous
                  // effects.length base, which shrank on sweeps and could collide.
                  instanceId: `frothing_stack_${self.id}_${state.counters.entity_seq ?? 0}_${index}`,
                  sourceInstanceId: self.id,
                  sourceTemplateId: "frothing_berserker",
                  modifierKey: "frothing_stack",
                  layer: 20,
                  targetId: self.id,
                }
              }),
              modifyCounter({ counterId: "entity_seq", operation: "add", value: 1 }),
            ];
          }
        }
      },
      modifiers: {
        frothing_stack: {
          calculateAttack: (base) => base + 1,
        }
      }
    },
    /**
     * Water Elemental — event-keyed trigger that reads damage *source*. "Freeze a
     * character damaged by this minion." Keys on DAMAGE_DEALT (the confirmed,
     * source-carrying hit) rather than the raw damageTaken residue: only combat
     * damage dealt BY this minion (`sourceId === self`) freezes, and a hit fully
     * absorbed by a Divine Shield never produces a DAMAGE_DEALT, so it never freezes.
     */
    water_elemental: {
      id: "water_elemental", name: "Water Elemental", cost: 4, type: "minion", baseAttack: 3, baseHealth: 6,
      text: "Freeze any character damaged by this minion.", race: "Elemental",
      triggers: {
        water_freeze: {
          on: "DAMAGE_DEALT",
          isExpired: expireSourceIfNotOnBattlefield,
          handle: (_state, self, action) => {
            if (action.payload?.sourceId !== self.id) return [];
            const targetId = action.payload?.targetId as string | undefined;
            return targetId ? [{ type: "FREEZE_TARGET", payload: { targetId } }] : [];
          },
        },
      },
    },
    /** Scarlet Crusader — 3/1 with Divine Shield (a divine_shield replacement effect). */
    scarlet_crusader: { id: "scarlet_crusader", name: "Scarlet Crusader", cost: 3, type: "minion", baseAttack: 3, baseHealth: 1, divineShield: true, text: "Divine Shield" },
    /** 1/1 token created by Polymorph. */
    sheep:            { id: "sheep",            name: "Sheep",            cost: 1, type: "minion", baseAttack: 1, baseHealth: 1, race: "Beast" },
    /** 1/1 token summoned by the Paladin hero power (Reinforce). */
    silver_hand_recruit: { id: "silver_hand_recruit", name: "Silver Hand Recruit", cost: 1, type: "minion", baseAttack: 1, baseHealth: 1 },

    // ── Taunt minions ───────────────────────────────────────────────────────
    goldshire_footman:  { id: "goldshire_footman",  name: "Goldshire Footman",   cost: 1, type: "minion", baseAttack: 1, baseHealth: 2, taunt: true, text: "Taunt" },
    senjin_shieldmasta: { id: "senjin_shieldmasta", name: "Sen'jin Shieldmasta", cost: 4, type: "minion", baseAttack: 3, baseHealth: 5, taunt: true, text: "Taunt" },
    lord_of_the_arena:  { id: "lord_of_the_arena",  name: "Lord of the Arena",   cost: 6, type: "minion", baseAttack: 6, baseHealth: 5, taunt: true, text: "Taunt" },

    // ── Charge minions ──────────────────────────────────────────────────────
    stonetusk_boar:  { id: "stonetusk_boar",  name: "Stonetusk Boar",  cost: 1, type: "minion", baseAttack: 1, baseHealth: 1, charge: true, text: "Charge", race: "Beast" },
    wolfrider:       { id: "wolfrider",       name: "Wolfrider",       cost: 3, type: "minion", baseAttack: 3, baseHealth: 1, charge: true, text: "Charge" },
    stormwind_knight:{ id: "stormwind_knight",name: "Stormwind Knight",cost: 4, type: "minion", baseAttack: 2, baseHealth: 5, charge: true, text: "Charge" },

    // ── Battlecry: draw a card ──────────────────────────────────────────────
    novice_engineer: {
      id: "novice_engineer", name: "Novice Engineer", cost: 2, type: "minion", baseAttack: 1, baseHealth: 1,
      text: "Battlecry: Draw a card.",
      resolvePlay: minionWithBattlecry((_s, _i, actingPlayerId) => [{ type: "DRAW_CARD", payload: { playerId: actingPlayerId } }]),
    },
    gnomish_inventor: {
      id: "gnomish_inventor", name: "Gnomish Inventor", cost: 4, type: "minion", baseAttack: 2, baseHealth: 4,
      text: "Battlecry: Draw a card.",
      resolvePlay: minionWithBattlecry((_s, _i, actingPlayerId) => [{ type: "DRAW_CARD", payload: { playerId: actingPlayerId } }]),
    },

    // ── Battlecry: deal damage ──────────────────────────────────────────────
    // Targeted battlecries declare validateTarget so the enumerator offers
    // per-character plays and the guard requires the choice — the player picks
    // the target, exactly like a targeted spell. (The enemy-hero fallback in
    // the battlecry body is unreachable through the guard; it only spares a
    // hand-rolled driver that omits targetId.)
    ironforge_rifleman: {
      id: "ironforge_rifleman", name: "Ironforge Rifleman", cost: 3, type: "minion", baseAttack: 2, baseHealth: 2,
      text: "Battlecry: Deal 1 damage.",
      validateTarget: targetIsHeroOrMinion,
      resolvePlay: minionWithBattlecry((state, _i, actingPlayerId, target) => {
        const targetId = target?.id ?? `hero_${opponentOf(state, actingPlayerId)}`;
        return [{ type: "DAMAGE_TARGET", payload: { targetId, amount: 1 } }];
      }),
    },
    stormpike_commando: {
      id: "stormpike_commando", name: "Stormpike Commando", cost: 5, type: "minion", baseAttack: 4, baseHealth: 2,
      text: "Battlecry: Deal 2 damage.",
      validateTarget: targetIsHeroOrMinion,
      resolvePlay: minionWithBattlecry((state, _i, actingPlayerId, target) => {
        const targetId = target?.id ?? `hero_${opponentOf(state, actingPlayerId)}`;
        return [{ type: "DAMAGE_TARGET", payload: { targetId, amount: 2 } }];
      }),
    },
    nightblade: {
      id: "nightblade", name: "Nightblade", cost: 5, type: "minion", baseAttack: 4, baseHealth: 4,
      text: "Battlecry: Deal 3 damage to the enemy hero.",
      // Battlecry: deal 3 damage to the ENEMY hero (no target choice).
      resolvePlay: minionWithBattlecry((state, _i, actingPlayerId) => [
        { type: "DAMAGE_TARGET", payload: { targetId: `hero_${opponentOf(state, actingPlayerId)}`, amount: 3 } },
      ]),
    },

    // ── Basic spells ────────────────────────────────────────────────────────
    arcane_explosion: {
      id: "arcane_explosion", name: "Arcane Explosion", cost: 2, type: "spell",
      text: "Deal 1 damage to all enemy minions.",
      // Deal 1 damage to all enemy minions.
      resolveEffect: (state, _instance, actingPlayerId) => {
        const enemyId = opponentOf(state, actingPlayerId);
        const enemyBoard = enemyId ? (state.fields.battlefield[enemyId] || []) : [];
        return enemyBoard.map(m => ({ type: "DAMAGE_TARGET", payload: { targetId: m.id, amount: 1 } }));
      },
    },
    arcane_intellect: {
      id: "arcane_intellect", name: "Arcane Intellect", cost: 3, type: "spell",
      text: "Draw 2 cards.",
      // Draw 2 cards — ONE chained action, not two siblings: sibling draws
      // both read the same top card (the simultaneity law, spec §4.1).
      resolveEffect: (_state, _instance, actingPlayerId) => [
        { type: "DRAW_CARD", payload: { playerId: actingPlayerId, count: 2 } },
      ],
    },
    holy_light: {
      id: "holy_light", name: "Holy Light", cost: 2, type: "spell",
      text: "Restore 6 Health.",
      validateTarget: targetIsHeroOrMinion,
      // Restore 6 Health.
      resolveEffect: (_state, _instance, _actingPlayerId, target) =>
        target ? [{ type: "HEAL_TARGET", payload: { targetId: target.id, amount: 6 } }] : [],
    },
    hammer_of_wrath: {
      id: "hammer_of_wrath", name: "Hammer of Wrath", cost: 4, type: "spell",
      text: "Deal 3 damage. Draw a card.",
      validateTarget: targetIsHeroOrMinion,
      // Deal 3 damage. Draw a card.
      resolveEffect: (_state, _instance, actingPlayerId, target) => {
        const actions: GameAction[] = [];
        if (target) actions.push({ type: "DAMAGE_TARGET", payload: { targetId: target.id, amount: 3 } });
        actions.push({ type: "DRAW_CARD", payload: { playerId: actingPlayerId } });
        return actions;
      },
    },
    hand_of_protection: {
      id: "hand_of_protection", name: "Hand of Protection", cost: 1, type: "spell",
      text: "Give a minion Divine Shield.",
      validateTarget: targetIsMinion,
      // Give a minion Divine Shield (unless it already has one).
      resolveEffect: (state, _instance, _actingPlayerId, target) =>
        target && !hasDivineShield(state, target.id)
          ? [addEffect(divineShieldEffect(target.id, target.entityId))]
          : [],
    },
    polymorph: {
      id: "polymorph", name: "Polymorph", cost: 4, type: "spell",
      text: "Transform a minion into a 1/1 Sheep.",
      validateTarget: targetIsMinion,
      // Transform the target minion into a 1/1 Sheep. The original leaves play to
      // the removed-from-play zone (NOT the graveyard — a transform is not a death,
      // so it triggers no deathrattles and can't be resurrected) and a fresh Sheep
      // token replaces it. Hearthstone transforms are permanent; a game with
      // revertible transforms (e.g. MTG) would instead keep the entity and swap its
      // face, which the PLACE_ENTITY / zone primitives already make expressible.
      resolveEffect: (state, _instance, _actingPlayerId, target) => {
        if (!target) return [];
        const ownerId = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, target.id)?.playerId;
        if (!ownerId) return [];
        return [
          moveEntity({ entityId: target.id, toField: "removed", toPlayerId: ownerId }),
          { type: "SUMMON_TOKEN", payload: { playerId: ownerId, templateId: "sheep" } },
        ];
      },
    },

    // ── Weapons ─────────────────────────────────────────────────────────────
    lights_justice: { id: "lights_justice", name: "Light's Justice", cost: 1, type: "weapon", baseAttack: 1, durability: 4 },

    // The Coin: given to the player on the draw. Gain 1 Mana Crystal this turn.
    the_coin: {
      id: "the_coin", name: "The Coin", cost: 0, type: "spell",
      text: "Gain 1 Mana Crystal this turn only.",
      resolveEffect: (_state, _instance, actingPlayerId) => [
        modifyCounter({ counterId: "mana", playerId: actingPlayerId, operation: "add", value: 1 }),
      ],
    },

    power_word_shield: {
      id: "power_word_shield",
      name: "Power Word: Shield",
      cost: 1,
      type: "spell",
      text: "Give a minion +2 Health. Draw a card.",
      validateTarget: (state, target) => {
        const loc = findEntity<HSCounters, HSFields, HSCardDef, HSEntityDef>(state, target.id);
        if (!loc) return "Target not found";
        if (loc.fieldName !== "battlefield") {
          return "Power Word: Shield can only target a Minion on the Battlefield.";
        }
        return true;
      },
      resolveEffect: (state, instance, actingPlayerId, target) => {
        if (target) {
          // entity_seq-minted id — see the note on Blessing of Might.
          const actions: GameAction[] = [
            addModifier({
                modifier: {
                  instanceId: `power_word_shield_${target.id}_${state.counters.entity_seq ?? 0}`,
                  sourceInstanceId: instance.id,
                  sourceTemplateId: "power_word_shield",
                  modifierKey: "power_word_shield_buff",
                  layer: 10,
                  targetId: target.id
                }
              }),
            modifyCounter({ counterId: "entity_seq", operation: "add", value: 1 }),
          ];

          actions.push({ type: "DRAW_CARD", payload: { playerId: actingPlayerId } });
          return actions;
        }
        return [];
      },
      modifiers: {
        power_word_shield_buff: {
          calculateHealth: (base) => base + 2,
          isExpired: expireTargetIfNotOnBattlefield
        }
      }
    },

    equality: {
      id: "equality",
      name: "Equality",
      cost: 2,
      type: "spell",
      text: "Change the Health of ALL minions to 1.",
      resolveEffect: (state, instance, actingPlayerId) => {
        const actions: GameAction[] = [];
        // entity_seq-minted ids — see the note on Blessing of Might. One local
        // increment per minion here, one counter bump enqueued alongside each.
        let seq = state.counters.entity_seq ?? 0;
        state.players.forEach(playerId => {
          const battlefield = state.fields.battlefield[playerId] || [];
          battlefield.forEach(minion => {
            actions.push(addModifier({
                modifier: {
                  instanceId: `equality_${minion.id}_${seq++}`,
                  sourceInstanceId: instance.id,
                  sourceTemplateId: "equality",
                  modifierKey: "equality_buff",
                  layer: 10,
                  targetId: minion.id
                }
              }));
            actions.push(modifyCounter({ counterId: "entity_seq", operation: "add", value: 1 }));
            // Equality sets max Health to 1 but does NOT heal: a minion carrying
            // any damageTaken now meets its 1-Health cap and dies to the
            // state-based death sweep (index.ts onStateSettled). Resetting
            // damageTaken here would spare wounded minions at 1 Health — wrong.
          });
        });
        return actions;
      },
      modifiers: {
        equality_buff: {
          calculateHealth: (_base) => 1,
          isExpired: expireTargetIfNotOnBattlefield
        }
      }
    },
};
