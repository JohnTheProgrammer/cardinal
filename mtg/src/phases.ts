import { GameDefinition, GameState, GameAction, HydratedEntity, Effect } from '@cardinal/engine/engine/types.js';
import { createPriorityPhase, createPriorityAction, foldStatModifiers, modifierAppliesTo, sweepEffects, collectTriggerFirings, sweepGameOver, gameOverError, mintFromSeq, drawTopCard } from '@cardinal/engine/dsls/shared.js';
import {
    modifyEntityCounter, removeEntity, internalOnly,
    findEntity, getCardBehavior, getBehaviorByTemplateId, shuffle, addModifier, addTrigger,
    removeEffect, revealEntity, concealEntity, visibleToOwner, visibleToNone,
} from '@cardinal/engine/engine/index.js';
import { modifyCounter, moveEntity, placeEntity } from './writes.js';
import { MtgInstanceCounters, MtgCardDef, MtgAbilityDef, MtgChoiceDef, MtgEntityDef, MtgCardInstance, MtgEntityInstance, abilityTemplateId, choiceTemplateId, PERMANENT_TYPES, isPermanentType, MtgCounters, MtgFields } from './types.js';
import { MtgDsl, getMtgDsl } from './dsl-ref.js';
import { payMana, payTwoPools, impulsePlayableCard, resolveManaAbility, ParsedCost, parseCost, serializeCost, addCosts, reduceGeneric, foldCostReduction, castingCost, chosenOptions, chosenOptionTargets, MTG_LIVE_FIELDS, pendingChoice, pendingChoiceError, haltedError, calculatePower, calculateToughness, hasKeyword, targetingRestrictionError, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, dealsInStep, anyFirstStrikers, lethalRemaining, attackersNeedingDivision, assignCombatDamage, enterBattlefieldReset, registerPrintedAbilities, mintCreatureTokens, mintAttachedToken, prowessKit, swiftspearProwess, monkProwess, emberheartProwess, apnapTriggerActions, emitTriggerSteps, battlefieldTargetType, targetCreatureOrPlayer, targetCreatureOrPlaneswalker, damageAnyTarget, MAX_HAND_SIZE, targetCreature, registerModifier, postPayOrCounter, sorcerySpeed, priorityPhase, priorityAction, emptyManaPools, manaStep, transformTo, dayNightSweep } from './utils.js';

export const mtgPhases: MtgDsl['phases'] = {
        untap: {
            id: 'untap',
            onExit: (state) => emptyManaPools(state),
            name: 'Untap Phase',
            // No player receives priority during untap (CR 502.4). shouldAdvance
            // still respects a pending choice (a choice must never be advanced
            // PAST — totality law); no current card posts an untap choice, so
            // this is inert defensively but rejects the latent deadlock.
            shouldAdvance: (state) => pendingChoice(state) === null,
            // Turn upkeep bundled with untapping: reset the land drop, clear any
            // leftover pool, untap the active player's tapped permanents, and
            // clear summoning sickness (a creature is sick until the start of its
            // controller's next turn — this IS that start).
            onEnter: (state) => {
                const pid = state.turnState.activePlayerId!;
                const actions: GameAction[] = [
                    modifyCounter({ counterId: 'lands_played_this_turn', playerId: pid, operation: 'set', value: 0 }),
                    // CR 502.4: no player receives priority during untap. The
                    // priority-gated guards (CAST_SPELL / ACTIVATE_ABILITY /
                    // ACTIVATE_MANA_ABILITY / EXCHANGE_PRIORITY) all reject unless
                    // `priority === pid`, so parking it to null (== "no player
                    // holds priority") makes every priority action illegal here.
                    // Untap uniquely never routes through manaStep.onEnter (which
                    // would set priority = active), so without this the counter
                    // stays STALE from last turn's end step (= the now-non-active
                    // player) and lets them act during the opponent's untap.
                    modifyCounter({ counterId: 'priority', operation: 'set', value: null }),
                ];
                // An extra turn beginning consumes one pending extra turn
                // (resolveTurn kept the same active player; this is the debit).
                if ((state.counters.extra_turns[pid] ?? 0) > 0) {
                    actions.push(modifyCounter({ counterId: 'extra_turns', playerId: pid, operation: 'add', value: -1 }));
                }
                // Day/Night (CR 726.2, a turn-based action of the untap
                // step): once day/night exists, it becomes night after a
                // spell-less active turn and day after a 2+-spell one —
                // flipping every daybound/nightbound permanent.
                const dn = state.counters.day_night ?? '';
                if (dn === 'day' && (state.counters.spells_cast_by_last_active ?? 0) === 0) {
                    actions.push(modifyCounter({ counterId: 'day_night', operation: 'set', value: 'night' }));
                    actions.push(...dayNightSweep(state, 'night'));
                } else if (dn === 'night' && (state.counters.spells_cast_by_last_active ?? 0) >= 2) {
                    actions.push(modifyCounter({ counterId: 'day_night', operation: 'set', value: 'day' }));
                    actions.push(...dayNightSweep(state, 'day'));
                }
                for (const p of state.players) {
                    if ((state.counters.cards_drawn_this_turn[p] ?? 0) !== 0) {
                        actions.push(modifyCounter({ counterId: 'cards_drawn_this_turn', playerId: p, operation: 'set', value: 0 }));
                    }
                    if ((state.counters.permanents_left_this_turn[p] ?? 0) !== 0) {
                        actions.push(modifyCounter({ counterId: 'permanents_left_this_turn', playerId: p, operation: 'set', value: 0 }));
                    }
                    // Defensive: any extra combat phase not consumed by combat_end's
                    // reroute (e.g. the turn ended before combat) doesn't carry over.
                    if ((state.counters.extra_combats[p] ?? 0) !== 0) {
                        actions.push(modifyCounter({ counterId: 'extra_combats', playerId: p, operation: 'set', value: 0 }));
                    }
                    if ((state.counters.cards_left_graveyard_this_turn[p] ?? 0) !== 0) {
                        actions.push(modifyCounter({ counterId: 'cards_left_graveyard_this_turn', playerId: p, operation: 'set', value: 0 }));
                    }
                    if ((state.counters.life_lost_this_turn[p] ?? 0) !== 0) {
                        actions.push(modifyCounter({ counterId: 'life_lost_this_turn', playerId: p, operation: 'set', value: 0 }));
                    }
                    if ((state.counters.spells_cast_this_turn[p] ?? 0) !== 0) {
                        actions.push(modifyCounter({ counterId: 'spells_cast_this_turn', playerId: p, operation: 'set', value: 0 }));
                    }
                    if ((state.counters.creature_spells_cast_this_turn[p] ?? 0) !== 0) {
                        actions.push(modifyCounter({ counterId: 'creature_spells_cast_this_turn', playerId: p, operation: 'set', value: 0 }));
                    }
                    if ((state.counters.life_gained_this_turn[p] ?? 0) !== 0) {
                        actions.push(modifyCounter({ counterId: 'life_gained_this_turn', playerId: p, operation: 'set', value: 0 }));
                    }
                    if ((state.counters.pending_creature_entry_counters[p] ?? 0) !== 0) {
                        // Kumano chapter II's "this turn" stamp expires unconsumed.
                        actions.push(modifyCounter({ counterId: 'pending_creature_entry_counters', playerId: p, operation: 'set', value: 0 }));
                    }
                }
                if ((state.counters.creatures_attacked_this_turn ?? 0) !== 0) {
                    actions.push(modifyCounter({ counterId: 'creatures_attacked_this_turn', operation: 'set', value: 0 }));
                }
                if ((state.counters.creatures_attacked_this_combat ?? 0) !== 0) {
                    actions.push(modifyCounter({ counterId: 'creatures_attacked_this_combat', operation: 'set', value: 0 }));
                }
                // Defensive: the extra-combat re-entry latch never survives a turn
                // (it is set on a reroute and cleared at the very next combat_start
                // in the same turn), but clear it at the turn boundary in case a
                // turn ended mid-reroute — symmetric to the extra_combats reset.
                if (state.counters.combat_reentry) {
                    actions.push(modifyCounter({ counterId: 'combat_reentry', operation: 'set', value: false }));
                }
                for (const perm of state.fields.battlefield[pid] || []) {
                    // skipsUntap def data ("doesn't untap during your untap
                    // step", the monoliths) — the permanent stays tapped until
                    // something else untaps it.
                    if (perm.counters?.tapped && !getCardBehavior(getMtgDsl(), perm).skipsUntap) {
                        actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'tapped', operation: 'set', value: false }));
                    }
                    if (perm.counters?.summoningSickness) {
                        actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'summoningSickness', operation: 'set', value: false }));
                    }
                }
                return actions;
            },
        },
        upkeep: {
            id: 'upkeep', name: 'Upkeep Phase', ...manaStep,
            onExit: (state) => emptyManaPools(state),
            onEnter: (state) => [
                ...(manaStep.onEnter?.(state) ?? []),
                // Semantic phase event — "at the beginning of your upkeep"
                // triggers key on it (Minsc & Boo; the W10 upkeep batch).
                { type: 'UPKEEP_BEGAN', payload: { playerId: state.turnState.activePlayerId! } },
            ],
            // The starting player skips the draw step of the game's first turn
            // (CR 103.8a) — and a skipped step never happens at all (no priority
            // round in it, no beginning-of-draw triggers), so upkeep routes
            // STRAIGHT to main1 on that turn. turnNumber is 0 only on the very
            // first turn of the game.
            next: (state) => state.turnState.turnNumber === 0 ? 'main1' : null,
        },
        draw: {
            id: 'draw',
            onExit: (state) => emptyManaPools(state),
            name: 'Draw Phase',
            shouldAdvance: manaStep.shouldAdvance!,
            onEnter: (state) => {
                // Unconditional: the first-turn skip (CR 103.8a) is routed around
                // this phase entirely by upkeep's `next`, never drawn-around here.
                return [
                    ...(manaStep.onEnter?.(state) ?? []),
                    // Semantic phase event ("at the beginning of your draw
                    // step" — Mana Vault's burn) BEFORE the turn's draw.
                    { type: 'DRAW_STEP_BEGAN', payload: { playerId: state.turnState.activePlayerId! } },
                    { type: 'DRAW_CARD', payload: { playerId: state.turnState.activePlayerId! } },
                ];
            },
        },
        main1: {
            id: 'main1', name: 'Pre-combat Main Phase', ...manaStep,
            onExit: (state) => emptyManaPools(state),
            // Semantic phase event — sagas add lore counters on it (CR 714.3b's
            // "after your draw step" ≈ as your first main begins).
            onEnter: (state) => [
                ...(manaStep.onEnter?.(state) ?? []),
                { type: 'MAIN1_BEGAN', payload: { playerId: state.turnState.activePlayerId! } },
            ],
        },
        combat_start: {
            id: 'combat_start', name: 'Beginning of Combat Phase', ...manaStep,
            onExit: (state) => emptyManaPools(state),
            // Semantic phase event ("at the beginning of combat on your
            // turn" — Luminarch Aspirant).
            onEnter: (state) => {
                const pid = state.turnState.activePlayerId!;
                return [
                    ...(manaStep.onEnter?.(state) ?? []),
                    // "This combat" is ONE combat's window — a fresh combat
                    // phase (incl. extra combats) opens with a clean tally.
                    ...((state.counters.creatures_attacked_this_combat ?? 0) !== 0
                        ? [modifyCounter({ counterId: 'creatures_attacked_this_combat', operation: 'set', value: 0 })] : []),
                    // An extra combat phase beginning consumes one pending extra
                    // combat (combat_end.next kept us in-turn; this is the debit —
                    // mirrors untap's extra_turns consumption). Gated on the
                    // `combat_reentry` latch (set by combat_end.onExit only when it
                    // rerouted here), NOT on `extra_combats > 0`: the FIRST combat
                    // of the turn must never debit, or an extra combat GRANTED
                    // before combat (an Aggravated-Assault-style main-phase grant)
                    // would be eaten by the first combat's entry and silently lost.
                    // The latch is only ever set on a reroute, so the first combat
                    // sees it false and honors the grant; the reroute then debits.
                    ...(state.counters.combat_reentry
                        ? [modifyCounter({ counterId: 'combat_reentry', operation: 'set', value: false }),
                           modifyCounter({ counterId: 'extra_combats', playerId: pid, operation: 'add', value: -1 })]
                        : []),
                    { type: 'COMBAT_BEGAN', payload: { playerId: pid } },
                ];
            },
        },
        combat_attackers: {
            id: 'combat_attackers', name: 'Declare Attackers Phase',
            onExit: (state) => emptyManaPools(state),
            shouldAdvance: manaStep.shouldAdvance!,
            // CR 508: declaring attackers is a TURN-BASED ACTION, done before
            // any player receives priority — modeled as a pending choice posted
            // as the step opens (chooser = active player), exactly like the
            // combat-damage turn-based action. The priority round (manaStep sets
            // priority = active) runs only AFTER the choice resolves.
            onEnter: (state) => [
                ...(manaStep.onEnter?.(state) ?? []),
                // An ended turn (CR 728) skips the turn-based declaration.
                ...(state.counters.end_turn_requested === true ? []
                    : postChoice(state, 'declare_attackers', state.turnState.activePlayerId!, {}, 'combat')),
            ],
            // CR 508.8: with no attacking creature once this step ends, skip the
            // declare-blockers and both combat-damage steps → straight to end of
            // combat (the PhaseDefinition.next routing hook).
            next: (state) => (state.fields.battlefield[state.turnState.activePlayerId ?? ''] || [])
                .some(c => c.counters?.attacking) ? null : 'combat_end',
        },
        combat_blockers: {
            id: 'combat_blockers', name: 'Declare Blockers Phase',
            onExit: (state) => emptyManaPools(state),
            shouldAdvance: manaStep.shouldAdvance!,
            // CR 509: declaring blockers is a TURN-BASED ACTION. Posted as a
            // pending choice (chooser = DEFENDER) as the step opens, while
            // manaStep.onEnter has already handed priority to the ACTIVE player.
            // So once blocks resolve the attacker holds the first window
            // (CR 509.4a) with no priority hack — and the defender can't sneak an
            // instant in before declaring blocks (the pending choice freezes).
            onEnter: (state) => {
                const defender = state.players.find(p => p !== state.turnState.activePlayerId);
                return [
                    ...(manaStep.onEnter?.(state) ?? []),
                    // An ended turn (CR 728) skips the turn-based declaration.
                    ...(defender && state.counters.end_turn_requested !== true
                        ? postChoice(state, 'declare_blockers', defender, {}, 'combat') : []),
                ];
            },
        },
        combat_damage: {
            id: 'combat_damage',
            onExit: (state) => emptyManaPools(state),
            name: 'Combat Damage Phase',
            shouldAdvance: manaStep.shouldAdvance!,
            // Combat damage is a turn-based action dealt as the step begins,
            // before anyone gets priority (CR 510). When no attacker is blocked
            // by 2+ creatures every assignment is forced, so the whole batch is
            // enqueued immediately (see assignCombatDamage — one simultaneous
            // batch, mutual lethal kills both fighters). A multi-blocked
            // attacker makes the division a real decision belonging to the
            // attacking player and depending on the board AT THIS MOMENT — so
            // it's a pending choice, and the ENTIRE batch is deferred into its
            // continuation to keep the step simultaneous (blockers' return
            // damage must not land before the attacker divides).
            onEnter: (state) => {
                const actions = [...(manaStep.onEnter?.(state) ?? [])];
                if (state.counters.first_strike_combat) {
                    actions.push(modifyCounter({ counterId: 'first_strike_combat', operation: 'set', value: false }));
                }
                if (attackersNeedingDivision(state, 'regular').length > 0) {
                    actions.push(...postChoice(state, 'assign_combat_damage', state.turnState.activePlayerId!, { step: 'regular' }, 'regular'));
                } else {
                    actions.push(...assignCombatDamage(state, {}, 'regular'));
                }
                return actions;
            },
        },
        combat_damage_first: {
            id: 'combat_damage_first',
            onExit: (state) => emptyManaPools(state),
            name: 'First-Strike Combat Damage Phase',
            // This step EXISTS only when a first/double striker is in combat
            // AT ENTRY (CR 510.5): with none, it advances immediately (no
            // phantom priority round). Once it EXISTS (the latch), it
            // completes under normal step-end rules even if every striker
            // dies mid-step — a live `anyFirstStrikers` re-check here used to
            // skip both the response window and the stack-empty condition.
            shouldAdvance: (state, lastAction) =>
                state.counters.first_strike_combat
                    ? manaStep.shouldAdvance!(state, lastAction)
                    : (state.fields.stack.length === 0 && pendingChoice(state) === null),
            onEnter: (state) => {
                if (!anyFirstStrikers(state)) return [];
                const actions = [
                    modifyCounter({ counterId: 'first_strike_combat', operation: 'set', value: true }),
                    ...(manaStep.onEnter?.(state) ?? []),
                ];
                if (attackersNeedingDivision(state, 'first').length > 0) {
                    actions.push(...postChoice(state, 'assign_combat_damage', state.turnState.activePlayerId!, { step: 'first' }, 'first'));
                } else {
                    actions.push(...assignCombatDamage(state, {}, 'first'));
                }
                return actions;
            },
        },
        combat_end: {
            id: 'combat_end',
            name: 'End of Combat Phase',
            shouldAdvance: manaStep.shouldAdvance!,
            onEnter: manaStep.onEnter!,
            // "After this phase, there is an additional combat phase" (Fear of
            // Missing Out): a pending extra combat reroutes back to the beginning
            // of combat instead of falling through to main2. combat_start debits
            // the counter; the reroute reads the post-onExit state (onExit only
            // clears attacker/blocker markers, so the count survives to here).
            next: (state) => (state.counters.extra_combats[state.turnState.activePlayerId ?? ''] ?? 0) > 0
                ? 'combat_start' : null,
            // Creatures stop being attackers/blockers AS THE STEP ENDS
            // (CR 511.3) — onExit drains against the pre-advance state, so
            // "at end of combat" effects still see attackers during the step.
            onExit: (state) => {
                const actions: GameAction[] = [];
                for (const pid of state.players) {
                    for (const perm of state.fields.battlefield[pid] || []) {
                        if (perm.counters?.attacking) {
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'attacking', operation: 'set', value: false }));
                        }
                        if (perm.counters?.blocking) {
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'blocking', operation: 'set', value: '' }));
                        }
                        if (perm.counters?.blocked) {
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'blocked', operation: 'set', value: false }));
                        }
                        if (perm.counters?.attackTarget) {
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'attackTarget', operation: 'set', value: '' }));
                        }
                    }
                }
                // Latch the re-entry when an extra combat is still pending (this
                // step's `next` will reroute to combat_start against the same
                // post-onExit count). combat_start reads this latch to debit —
                // so the debit is tied to the reroute, and the FIRST combat's
                // entry never consumes a grant made before combat. Set only on
                // the reroute path (extra_combats > 0), so a normal turn's
                // combat_end adds nothing here.
                if ((state.counters.extra_combats[state.turnState.activePlayerId ?? ''] ?? 0) > 0) {
                    actions.push(modifyCounter({ counterId: 'combat_reentry', operation: 'set', value: true }));
                }
                actions.push(...emptyManaPools(state));
                return actions;
            },
        },
        main2: {
            id: 'main2', name: 'Post-combat Main Phase', ...manaStep,
            onExit: (state) => emptyManaPools(state),
            // Semantic phase event — with MAIN1_BEGAN it covers "at the
            // beginning of your next main phase" (Mana Drain's mana gift).
            onEnter: (state) => [
                ...(manaStep.onEnter?.(state) ?? []),
                { type: 'MAIN2_BEGAN', payload: { playerId: state.turnState.activePlayerId! } },
            ],
        },
        end: {
            id: 'end', name: 'End Step', ...manaStep,
            onExit: (state) => emptyManaPools(state),
            // Semantic phase event: "at the beginning of the end step"
            // triggers key on it (Underworld Breach's self-sacrifice).
            onEnter: (state) => [
                ...(manaStep.onEnter?.(state) ?? []),
                { type: 'END_STEP_BEGAN', payload: { playerId: state.turnState.activePlayerId! } },
                // "At the beginning of the monarch's end step, that player
                // draws a card" — the monarch mechanic's standing trigger.
                ...(state.counters.monarch !== '' && state.counters.monarch === state.turnState.activePlayerId
                    ? [{ type: 'DRAW_CARD', payload: { playerId: state.counters.monarch } } as GameAction]
                    : []),
            ],
        },
        cleanup: {
            id: 'cleanup',
            onExit: (state) => emptyManaPools(state),
            name: 'Cleanup Step',
            // Cleanup normally grants no priority and passes through — but it
            // can't end while the discard-to-hand-size choice is unanswered.
            shouldAdvance: (state) => pendingChoice(state) === null,
            // Cleanup (CR 514): the active player discards to maximum hand size
            // (514.1 — a pending choice when over), marked damage wears off,
            // "this turn" riders and until-end-of-turn effects end, and
            // per-turn ability activations reset.
            onEnter: (state) => {
                const actions: GameAction[] = [];
                const active = state.turnState.activePlayerId!;
                // "End the turn" consumed — cleanup is the reset chokepoint.
                if (state.counters.end_turn_requested === true) {
                    actions.push(modifyCounter({ counterId: 'end_turn_requested', operation: 'set', value: false }));
                }
                // CR 726.2 handoff: remember how many spells THIS turn's
                // active player cast, for the next untap's day/night check
                // (extra turns keep the same active player, so "the other
                // player's tally" would lie).
                if ((state.counters.day_night ?? '') !== '') {
                    actions.push(modifyCounter({ counterId: 'spells_cast_by_last_active', operation: 'set', value: state.counters.spells_cast_this_turn[active] ?? 0 }));
                }
                // Tamiyo's emblem: a permanent player-anchored 'no_max_hand'
                // permission row lifts the limit entirely (CR 402.2).
                const noMax = (state.effects ?? []).some(e =>
                    e.kind === 'permission' && e.key === 'no_max_hand' && e.targetId === active);
                const excess = noMax ? 0 : (state.fields.hand[active] || []).length - MAX_HAND_SIZE;
                if (excess > 0) {
                    actions.push(...postChoice(state, 'cleanup_discard', active, { excess }, active));
                }
                for (const pid of state.players) {
                    for (const perm of state.fields.battlefield[pid] || []) {
                        if ((perm.counters?.damage ?? 0) > 0) {
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'damage', operation: 'set', value: 0 }));
                        }
                        if (perm.counters?.deathtouched) {
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'deathtouched', operation: 'set', value: false }));
                        }
                        if (perm.counters?.damagedByPlayers) {
                            // Damage provenance ends with the damage marks.
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'damagedByPlayers', operation: 'set', value: '' }));
                        }
                        if (perm.counters?.attackedThisTurn) {
                            // Attack provenance (Lightshield Array) ends with the turn.
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'attackedThisTurn', operation: 'set', value: false }));
                        }
                        for (const key of Object.keys(perm.counters ?? {})) {
                            if (key.startsWith('activations_') && (perm.counters![key] as number) > 0) {
                                actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: key, operation: 'set', value: 0 }));
                            }
                        }
                    }
                }
                // Until-end-of-turn modifiers end now: any registered effect whose
                // behavior entry is flagged `untilEndOfTurn` is removed.
                for (const eff of state.effects ?? []) {
                    if (eff.kind !== 'modifier' || !getMtgDsl().cards?.[eff.sourceTemplateId]) continue;
                    if (getBehaviorByTemplateId(getMtgDsl(), eff.sourceTemplateId).modifiers?.[eff.key]?.untilEndOfTurn) {
                        actions.push(removeEffect({ instanceId: eff.instanceId }));
                    }
                }
                // Temporary full-copies revert as the turn ends (Shifting
                // Woodland, Saheeli's −2): counters.revertTo names the
                // original face; transformTo back is the same-object path
                // (no re-entry, counters persist — CR 707 copy semantics).
                for (const pid of state.players) {
                    for (const perm of state.fields.battlefield[pid] || []) {
                        const revertTo = perm.counters?.revertTo as string | undefined;
                        if (revertTo !== undefined && revertTo !== '') {
                            actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'revertTo', operation: 'set', value: '' }));
                            actions.push(...transformTo(state, perm.id, revertTo));
                        }
                    }
                }
                // "This turn" DISEMBODIED effects end now: any effect row
                // stamped counters.untilEndOfTurn (exile_on_death riders,
                // Yawgmoth's Will's permission + graveyard-replacement) —
                // registry-hosted behaviors have no card-hosted expiry hook,
                // so the stamp is their lifetime.
                for (const eff of state.effects ?? []) {
                    if (eff.counters?.untilEndOfTurn) {
                        actions.push(removeEffect({ instanceId: eff.instanceId }));
                    } else if (typeof eff.counters?.expiresAfterTurn === 'number'
                        && state.turnState.turnNumber >= eff.counters.expiresAfterTurn) {
                        // Spans-beyond-this-turn effects ("until your next
                        // turn", Tamiyo +2) expire at the stamped turn's cleanup.
                        actions.push(removeEffect({ instanceId: eff.instanceId }));
                    }
                }
                return actions;
            },
        },
};

export const mtgTurns: MtgDsl['turns'] = {
        standard_turn: {
            id: 'standard_turn',
            name: 'Standard Turn',
            phases: [
                'untap', 'upkeep', 'draw', 'main1',
                'combat_start', 'combat_attackers', 'combat_blockers',
                'combat_damage_first', 'combat_damage', 'combat_end',
                'main2', 'end', 'cleanup',
            ],
        }
};
