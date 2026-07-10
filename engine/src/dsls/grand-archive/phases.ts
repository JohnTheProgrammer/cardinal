import { GameState, GameAction, GameActionDefinition, PhaseDefinition } from '../../engine/types.js';
import { createPriorityPhase, drawTopCard } from '../shared.js';
import { modifyEntityCounter, removeEffect, getCardBehavior, getBehaviorByTemplateId, internalOnly } from '../../engine/index.js';
import { modifyCounter, moveEntity } from './writes.js';
import { GACounters, GAFields, GACardDef, GAEntityDef } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';
import { stackShouldAdvance } from './stack.js';
import { expireEndOfTurnShields } from './prevention.js';
import { combatInProgress, activeCombat, eligibleRetaliators } from './utils.js';
import { combatDamageStep, openInterceptWindow, postRetaliationChoice } from './combat.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;
type GAPhase = PhaseDefinition<GACounters, GAFields, GACardDef, GAEntityDef>;
type GAAction = GameActionDefinition<GACounters, GAFields, GACardDef, GAEntityDef>;

/** A pure marker emitted as each phase is entered (payload: `{ phase, player }`) —
 *  the event "at the beginning of your <phase>" abilities observe (Arcanist's Prism
 *  keys on recollection). No state change (like MTG's CARD_DRAWN); the triggers it
 *  wakes mint onto the Effects Stack via the normal settle machinery. */
const phaseEntered: GAAction = {
    id: 'PHASE_ENTERED',
    guard: internalOnly,
    execute: () => [],
};

export const phaseActions: Record<string, GAAction> = {
    [phaseEntered.id]: phaseEntered,
};

// Every GA phase is priority-based (like MTG): the turn player gets Opportunity
// on entry, and the phase advances once all players pass over an EMPTY Effects
// Stack (stackShouldAdvance — an occupied stack freezes the phase until it
// resolves). The onEnter reuses the shared priority reset, then runs the phase's
// turn-based actions (awaken, return memory, draw) before that first Opportunity.
const base = createPriorityPhase<GACounters, GAFields, GACardDef, GAEntityDef>();

/** A priority phase whose onEnter also runs `extra` (the phase's turn-based
 *  actions) after the shared priority/pass reset. Advancement is stack-aware. */
function priorityPhaseWith(
    id: string,
    name: string,
    extra?: (state: GAState) => GameAction[],
): GAPhase {
    return {
        id,
        name,
        shouldAdvance: stackShouldAdvance,
        onEnter: (state: GAState) => {
            const active = state.turnState.activePlayerId;
            return [
                ...(base.onEnter?.(state) ?? []),
                // Announce the phase so "beginning of <phase>" abilities can fire onto
                // the stack (settle machinery), BEFORE this phase's turn-based `extra`.
                ...(active ? [{ type: 'PHASE_ENTERED', payload: { phase: id, player: active } } as GameAction] : []),
                ...(extra?.(state) ?? []),
            ];
        },
    };
}

/** Wake Up: the turn player un-rests all their units and the once-per-turn
 *  materialize latch resets. */
function wakeUpActions(state: GAState): GameAction[] {
    const active = state.turnState.activePlayerId;
    if (!active) return [];
    const actions: GameAction[] = [
        modifyCounter({ counterId: 'materialized_this_turn', playerId: active, operation: 'set', value: false }),
        modifyCounter({ counterId: 'attacks_this_turn', playerId: active, operation: 'set', value: 0 }),
        modifyCounter({ counterId: 'mage_actions_this_turn', playerId: active, operation: 'set', value: 0 }),
        modifyCounter({ counterId: 'champion_attacked_this_turn', playerId: active, operation: 'set', value: false }),
        modifyCounter({ counterId: 'champion_dealt_combat_damage_this_turn', playerId: active, operation: 'set', value: false }),
    ];
    for (const unit of state.fields.field[active] ?? []) {
        if (unit.counters?.rested) {
            actions.push(modifyEntityCounter({ entityId: unit.id, counterKey: 'rested', operation: 'set', value: false }));
        }
    }
    return actions;
}

/** Arm the deferred recollection: the mandatory return-memory-to-hand runs only
 *  AFTER any "beginning of recollection" abilities have resolved (rules: they go
 *  on the stack first — Arcanist's Prism recycles memory into the deck before it
 *  would be returned). onStateSettled discharges this latch once the stack is clear
 *  (see index.ts). Without such an ability, the discharge fires the same settle. */
function armRecollection(state: GAState): GameAction[] {
    const active = state.turnState.activePlayerId;
    if (!active) return [];
    return [modifyCounter({ counterId: 'pending_recollection', playerId: active, operation: 'set', value: true })];
}

/** The recollection turn-based action itself: the turn player returns ALL cards in
 *  memory to hand. Each card is a distinct id, so these sibling moves don't race
 *  (unlike a "draw N" which must be a continuation chain). Discharged from
 *  onStateSettled once beginning-of-recollection abilities have resolved. */
export function recollectionReturnToHand(state: GAState, active: string): GameAction[] {
    return (state.fields.memory[active] ?? []).map(card =>
        moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: active }));
}

/** Draw: the turn player draws one. Drawing from an empty main deck sets the
 *  deck-out loss latch (swept in onStateSettled). First-turn skips are handled
 *  by resolveTurn (P1 starts at main, P2 at draw), so this always draws when reached. */
function drawActions(state: GAState): GameAction[] {
    const active = state.turnState.activePlayerId;
    if (!active) return [];
    return drawTopCard(state, active, {
        deckField: 'main_deck',
        handField: 'hand',
        onEmpty: (pid) => [modifyCounter({ counterId: 'decked', playerId: pid, operation: 'set', value: true })],
    });
}

/** End of turn: temporary damage on allies (and other non-champion units) is
 *  removed (champion damage is permanent — left untouched), and any attack cards
 *  left unspent in a champion's intent are put into the graveyard. */
function endActions(state: GAState): GameAction[] {
    const actions: GameAction[] = [];
    for (const pid of state.players) {
        for (const unit of state.fields.field[pid] ?? []) {
            if (getCardBehavior(getGrandArchiveDsl(), unit).type === 'champion') continue;
            if (((unit.counters?.damage as number | undefined) ?? 0) > 0) {
                actions.push(modifyEntityCounter({ entityId: unit.id, counterKey: 'damage', operation: 'set', value: 0 }));
            }
        }
        for (const card of state.fields.intent[pid] ?? []) {
            actions.push(moveEntity({ entityId: card.id, toField: 'graveyard', toPlayerId: pid }));
        }
    }
    // Wear off "until end of turn" effects — modifiers (Arcane Sight's +1 level),
    // granted triggers (Lorraine, Blademaster's temporary On-Kill draw), and unused
    // prevention shields (Deflecting Edge et al.), the same way MTG's cleanup step
    // removes its untilEndOfTurn-flagged effects.
    for (const eff of state.effects ?? []) {
        const behavior = getBehaviorByTemplateId(getGrandArchiveDsl(), eff.sourceTemplateId);
        const logic = eff.kind === 'modifier' ? behavior.modifiers?.[eff.key]
            : eff.kind === 'trigger' ? behavior.triggers?.[eff.key]
            : undefined;
        if ((logic as { untilEndOfTurn?: boolean } | undefined)?.untilEndOfTurn) {
            actions.push(removeEffect({ instanceId: eff.instanceId }));
        }
    }
    actions.push(...expireEndOfTurnShields(state));
    return actions;
}

/** The detached combat step phases (declared below, absent from the turn's phase
 *  list): combat is entered on-demand from Main and is re-entrant within a turn,
 *  so its steps route via PhaseDefinition.next instead of the linear phase order.
 *  Kept as a const so no caller spells a combat phase id by hand. */
export const COMBAT_PHASE = {
    declaration: 'combat_declaration',
    retaliation: 'combat_retaliation',
    damage: 'combat_damage',
} as const;

export const grandArchivePhases: Record<string, GAPhase> = {
    wake_up: priorityPhaseWith('wake_up', 'Wake Up Phase', wakeUpActions),
    materialize: priorityPhaseWith('materialize', 'Materialize Phase'),
    recollection: priorityPhaseWith('recollection', 'Recollection Phase', armRecollection),
    draw: priorityPhaseWith('draw', 'Draw Phase', drawActions),
    // Main advances the moment an attack declaration puts a combat entity on the
    // board (no all-pass needed — the response window lives in combat_declaration)
    // and routes into the detached combat steps; a natural all-pass still sends it
    // to End via the phase order. NOTE: returning from combat re-enters Main, so
    // its onEnter (priority reset + PHASE_ENTERED{main}) fires once per combat
    // return — a future "at the beginning of your Main Phase" trigger must guard
    // on a first-entry-per-turn ordinal, not the bare event.
    main: {
        ...priorityPhaseWith('main', 'Main Phase'),
        shouldAdvance: (state: GAState) => combatInProgress(state) || stackShouldAdvance(state),
        next: (state: GAState) => combatInProgress(state) ? COMBAT_PHASE.declaration : null,
    },
    end: priorityPhaseWith('end', 'End Phase', endActions),

    // ── Combat steps (GA combat, faithful order: declaration → retaliation →
    // damage). Each is an ordinary priority phase — FAST cards ride Opportunity,
    // an all-pass over an empty stack advances the step — whose turn-based action
    // posts that step's forced defender decision (a pending choice, which freezes
    // the pass count at 0 until answered, so the response window always follows
    // the decision). Routing: declaration skips retaliation when the defender has
    // no eligible retaliator; damage removes the combat entity in its onEnter and
    // routes back to Main once the post-damage window all-passes.
    [COMBAT_PHASE.declaration]: {
        ...priorityPhaseWith(COMBAT_PHASE.declaration, 'Combat — Attack Declaration', openInterceptWindow),
        next: (state: GAState) => {
            const combat = activeCombat(state);
            if (!combat) return COMBAT_PHASE.damage; // damage step no-ops and unwinds to Main
            return eligibleRetaliators(state, combat.counters!.defender as string).length > 0
                ? COMBAT_PHASE.retaliation : COMBAT_PHASE.damage;
        },
    },
    [COMBAT_PHASE.retaliation]: {
        ...priorityPhaseWith(COMBAT_PHASE.retaliation, 'Combat — Retaliation', postRetaliationChoice),
        next: () => COMBAT_PHASE.damage,
    },
    [COMBAT_PHASE.damage]: {
        id: COMBAT_PHASE.damage,
        name: 'Combat — Damage',
        // Deliberately NOT a fresh priority window: no pass/priority reset, so the
        // all-pass that closed the previous step carries over and — when the damage
        // puts nothing on the stack — the step unwinds to Main within the same
        // dispatch (parity with the pre-phase combat flow). Damage/death triggers
        // mint onto the Effects Stack at the post-advance settle and get their
        // response window in Main, exactly as before.
        shouldAdvance: stackShouldAdvance,
        onEnter: (state: GAState) => [
            ...(state.turnState.activePlayerId
                ? [{ type: 'PHASE_ENTERED', payload: { phase: COMBAT_PHASE.damage, player: state.turnState.activePlayerId } } as GameAction]
                : []),
            ...combatDamageStep(state),
        ],
        next: () => 'main',
    },
};

export const grandArchiveTurns = {
    standard_turn: {
        id: 'standard_turn',
        name: 'Standard Turn',
        phases: ['wake_up', 'materialize', 'recollection', 'draw', 'main', 'end'],
    },
};
