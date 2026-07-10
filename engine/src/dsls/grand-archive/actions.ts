import { GameActionDefinition } from '../../engine/types.js';
import { createSubmitChoiceAction } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';
import { stackActions } from './stack.js';
import { materializeActions } from './materialize.js';
import { combatActions, damageActions } from './combat.js';
import { effectActions } from './effects.js';
import { phaseActions } from './phases.js';

type GAAction = GameActionDefinition<GACounters, GAFields, GACardDef, GAEntityDef>;

export const grandArchiveGameActions: Record<string, GAAction> = {
    // The Effects Stack + Opportunity: EXCHANGE_PRIORITY (stack-aware pass),
    // ACTIVATE (put a card on the stack), RESOLVE_TOP_OF_STACK (LIFO resolve).
    ...stackActions,
    /** The shared mid-resolution answer action (pending-choice primitive). Wired
     *  now for the intercept redirect and future choice-posting cards. */
    SUBMIT_CHOICE: createSubmitChoiceAction(getGrandArchiveDsl),
    // Materialize phase: put a regalia/champion onto the field (pays memory cost).
    ...materializeActions,
    // Combat (detached combat_* phases routed from Main — see phases.ts):
    // DECLARE_ATTACK and the shared DAMAGE_TARGET/DAMAGE_DEALT pipeline. There is
    // no combat-advance action; all-passes move the combat phase like any other.
    ...combatActions,
    ...damageActions,
    // Card-driven effects: DRAW_CARD (arbitrary draws) + ALLY_DIED (the death event
    // On-Death triggers observe).
    ...effectActions,
    // Phase-lifecycle markers: PHASE_ENTERED (beginning-of-phase trigger event).
    ...phaseActions,
};
