import { GameState, GameAction, GameActionDefinition } from '../../engine/types.js';
import {
    modifyEntityCounter, removeEntity,
    getCardBehavior, findEntity, internalOnly,
} from '../../engine/index.js';
import { modifyCounter, placeEntity, moveEntity } from './writes.js';
import { haltedError, postChoice, mintFromSeq, createDamageActions } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef, GACardInstance } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';
import { calculatePower, combatInProgress, activeCombat, eligibleRetaliators, interceptAllies, isWeapon, effectiveWeaponPower } from './utils.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;
type GAAction = GameActionDefinition<GACounters, GAFields, GACardDef, GAEntityDef>;

// ─── Combat (detached engine phases, routed from Main) ──────────────────────────
//
// GA combat is entered on-demand from Main by declaring an attack and returns to
// Main — re-entrant, so its steps can't sit in the turn's LINEAR phase list.
// Instead they are DETACHED phases (declared in dsl.phases, absent from the turn:
// combat_declaration → combat_retaliation → combat_damage, see phases.ts) reached
// and unwound via PhaseDefinition.next routing: Main routes in while a combat is
// live, combat_damage routes back to Main. The combat DATA is a pseudo-entity in
// the `combat` field (attacker/target/defender/weapon/cleave — no step counter;
// the phase pointer IS the step), and its presence gates legality (no second
// attack mid-combat) and drives the routing. The steps mix existing primitives:
//   - response windows (FAST cards) ride Opportunity: each combat phase is a
//     priority phase, advancing on an all-pass over an empty Effects Stack —
//     exactly like every other GA phase (no special-case in stack.ts);
//   - forced defender decisions (intercept redirect, retaliation) are PENDING
//     CHOICES posted by the phase onEnters — the freeze gives "only this player
//     decides" for free, and holds the pass count at 0 until answered;
//   - combat damage is ONE simultaneous batch (the simultaneity law): the attacker
//     and every retaliator deal their power against a single snapshot, so mutual
//     kills are correct.

/** Emit the simultaneous combat-damage batch and end the combat. The attacker
 *  deals its power to the target; each flagged retaliator deals its power to the
 *  attacker — all computed against THIS snapshot (siblings), so a retaliator kills
 *  the attacker even as it dies to it. Then clear the retaliation flags, remove the
 *  combat entity, and hand Opportunity back to the turn player (back to Main). */
function damageAndEndCombat(state: GAState, combat: GACardInstance): GameAction[] {
    const attackerId = combat.counters!.attacker as string;
    const targetId = combat.counters!.target as string;
    const defenderId = combat.counters!.defender as string;
    const cleave = combat.counters?.cleave === true;
    const actions: GameAction[] = [];

    const weaponId = combat.counters?.weapon as string | undefined;
    const attackerLoc = findEntity(state, attackerId);
    const attacker = attackerLoc?.entity as GACardInstance | undefined;
    if (attacker) {
        // Weapon power (if a weapon was used) adds to the resolved intent/attack-card
        // power — "the sum of those cards' attack stats."
        let power = calculatePower(state, attacker);
        if (weaponId) {
            const weapon = findEntity(state, weaponId)?.entity as GACardInstance | undefined;
            if (weapon && attackerLoc?.playerId) power += effectiveWeaponPower(state, attackerLoc.playerId, weapon);
        }
        if (power > 0) {
            // Cleave fans the same power across EVERY unit the defender controls (one
            // simultaneous damage batch — the simultaneity law); a normal attack hits
            // the single target. The prevention flag (combat) rides each instance.
            const victims = cleave ? (state.fields.field[defenderId] ?? []).map(u => u.id) : [targetId];
            for (const victimId of victims) {
                actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: victimId, amount: power, sourceId: attackerId, combat: true } });
            }
            // Latch "your champion dealt combat damage this turn" (Infusion's cost cut).
            if (attackerLoc?.playerId && getCardBehavior(getGrandArchiveDsl(), attacker).type === 'champion') {
                actions.push(modifyCounter({ counterId: 'champion_dealt_combat_damage_this_turn', playerId: attackerLoc.playerId, operation: 'set', value: true }));
            }
        }
    }
    for (const pid of state.players) {
        for (const unit of state.fields.field[pid] ?? []) {
            if (!unit.counters?.retaliating) continue;
            const power = calculatePower(state, unit);
            if (power > 0) actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: attackerId, amount: power, sourceId: unit.id, combat: true } });
            actions.push(modifyEntityCounter({ entityId: unit.id, counterKey: 'retaliating', operation: 'set', value: false }));
        }
    }

    // A champion attack spends the attack cards in its intent to the graveyard. An
    // attack card's On-Hit trigger observes the DAMAGE_DEALT this attack emitted
    // (source = the champion) and looks back on it as the card lands here.
    if (attacker && attackerLoc?.playerId && getCardBehavior(getGrandArchiveDsl(), attacker).type === 'champion') {
        for (const card of state.fields.intent[attackerLoc.playerId] ?? []) {
            actions.push(moveEntity({ entityId: card.id, toField: 'graveyard', toPlayerId: attackerLoc.playerId }));
        }
    }
    // A used weapon loses one durability counter in the Damage Step; it is sacrificed
    // (banished) once it reaches 0, by the weapon SBA in onStateSettled.
    if (weaponId) {
        actions.push(modifyEntityCounter({ entityId: weaponId, counterKey: 'durability', operation: 'add', value: -1 }));
    }

    actions.push(removeEntity({ entityId: combat.id }));
    return actions;
}

/** combat_damage.onEnter turn-based action: the damage batch, then combat ends
 *  (the combat entity is removed; the phase's `next` routes back to Main once the
 *  post-damage response window all-passes). No-op if no combat is live. */
export function combatDamageStep(state: GAState): GameAction[] {
    const combat = activeCombat(state);
    return combat ? damageAndEndCombat(state, combat) : [];
}

/** combat_declaration.onEnter turn-based action: open the intercept window — a
 *  champion under attack may be shielded by an awake Intercept ally. The
 *  DEFENDER's decision, so a pending choice (frozen until answered — the FAST
 *  response window only opens after it). Cleave "can't be intercepted", so a
 *  cleave declaration skips the window entirely. */
export function openInterceptWindow(state: GAState): GameAction[] {
    const combat = activeCombat(state);
    if (!combat || combat.counters?.cleave === true) return [];
    const defenderId = combat.counters!.defender as string;
    const targetId = combat.counters!.target as string;
    if (interceptAllies(state, defenderId, targetId).length === 0) return [];
    return postChoice(getGrandArchiveDsl(), state, 'intercept', defenderId, { combat: combat.id }, combat.id);
}

/** combat_retaliation.onEnter turn-based action: post the retaliation decision to
 *  the defender (frozen until answered; the pre-damage response window follows). */
export function postRetaliationChoice(state: GAState): GameAction[] {
    const combat = activeCombat(state);
    if (!combat) return [];
    return postChoice(getGrandArchiveDsl(), state, 'retaliation', combat.counters!.defender as string, { combat: combat.id }, combat.id);
}

/** Is this a Cleave attack? True when a champion attacks with a resolved attack
 *  card in its intent carrying the Cleave keyword (Hurricane Sweep). Cleave hits
 *  all of the chosen opponent's units and can't be intercepted. Allies can't Cleave
 *  in the pool (only a champion has intent), so this is champion-only. */
function isCleaveAttack(state: GAState, actor: string, attackerType: string): boolean {
    if (attackerType !== 'champion') return false;
    return (state.fields.intent[actor] ?? []).some(
        c => getCardBehavior(getGrandArchiveDsl(), c).cleave === true);
}

/** Declare an attack (turn player, Main, holds Opportunity, no stack/combat in
 *  progress). Rests the attacker, creates the combat entity, and opens the
 *  post-declaration response window — or, if the target is the defender's champion
 *  and they have an awake Intercept ally, posts the intercept choice first. */
const declareAttack: GAAction = {
    id: 'DECLARE_ATTACK',
    guard: (state, action) => {
        const halt = haltedError(state);
        if (halt) return halt;
        const actor = action.playerId ?? '';
        if (actor !== state.turnState.activePlayerId) return 'Only the turn player may declare an attack.';
        if (state.turnState.phaseId !== 'main') return 'Attacks are declared during your Main phase.';
        if (state.counters.priority !== actor) return `${actor} does not have Opportunity.`;
        if (state.fields.stack.length > 0) return 'Cannot declare an attack while the Effects Stack is occupied.';
        if (combatInProgress(state)) return 'A combat is already in progress.';

        const attackerId = action.payload?.attacker as string | undefined;
        const attackerLoc = attackerId ? findEntity(state, attackerId) : undefined;
        if (!attackerLoc || attackerLoc.fieldName !== 'field' || attackerLoc.playerId !== actor) {
            return `'${attackerId}' is not your unit on the field.`;
        }
        const attacker = attackerLoc.entity as GACardInstance;
        const attackerType = getCardBehavior(getGrandArchiveDsl(), attacker).type;
        if (attackerType !== 'ally' && attackerType !== 'champion') {
            return 'Only an ally or your champion can attack.';
        }
        if (attacker.counters?.rested) return 'That unit is rested and cannot attack.';

        // A champion may attack with a weapon and/or its resolved attack cards (intent).
        // Validate an optional chosen weapon: an equipped weapon you control with
        // durability left (only a champion attacks with a weapon).
        const weaponId = action.payload?.weapon as string | undefined;
        let weaponPower = 0;
        if (weaponId !== undefined) {
            if (attackerType !== 'champion') return 'Only a champion can attack with a weapon.';
            const wLoc = findEntity(state, weaponId);
            const weapon = wLoc?.entity as GACardInstance | undefined;
            if (!weapon || wLoc?.playerId !== actor || wLoc?.fieldName !== 'field' || !isWeapon(getCardBehavior(getGrandArchiveDsl(), weapon))) {
                return `'${weaponId}' is not a weapon on your field.`;
            }
            if (((weapon.counters?.durability as number | undefined) ?? 0) <= 0) return 'That weapon has no durability left.';
            weaponPower = effectiveWeaponPower(state, actor, weapon);
        }
        // The champion needs SOME attack source: attack cards in intent OR a weapon.
        if (attackerType === 'champion' && (state.fields.intent[actor] ?? []).length === 0 && weaponId === undefined) {
            return 'Your champion needs an attack card in its intent or a weapon to attack.';
        }
        if (calculatePower(state, attacker) + weaponPower <= 0) return 'A unit with 0 power cannot attack.';

        const targetId = action.payload?.target as string | undefined;
        const targetLoc = targetId ? findEntity(state, targetId) : undefined;
        if (!targetLoc || targetLoc.fieldName !== 'field' || targetLoc.playerId === actor) {
            return 'Target must be an opposing unit on the field.';
        }
        return true;
    },
    // ENUMERATE (2026-07-04, client offers): SINGLES — one shape per legal
    // (attacker, target) pair; a champion with an equipped weapon also gets
    // the weapon variant per weapon. Guard-filtered (rested/power/intent
    // gates hold). GA declares one attack at a time, so unlike MTG these
    // singles ARE complete declarations, not fragments to compose.
    enumerate: (state, playerId) => {
        const out: GameAction[] = [];
        const dsl = getGrandArchiveDsl();
        const mine = state.fields.field[playerId] ?? [];
        const targets = state.players
            .filter(pid => pid !== playerId)
            .flatMap(pid => (state.fields.field[pid] ?? []).map(u => u.id));
        const weapons = mine.filter(u => isWeapon(getCardBehavior(dsl, u))).map(u => u.id);
        for (const unit of mine) {
            const kind = getCardBehavior(dsl, unit).type;
            if (kind !== 'ally' && kind !== 'champion') continue;
            for (const target of targets) {
                const variants: Record<string, unknown>[] = [{ attacker: unit.id, target }];
                if (kind === 'champion') {
                    for (const weapon of weapons) variants.push({ attacker: unit.id, target, weapon });
                }
                for (const payload of variants) {
                    const shape: GameAction = { type: 'DECLARE_ATTACK', playerId, payload };
                    if (declareAttack.guard!(state, shape, { origin: 'external' }) === true) out.push(shape);
                }
            }
        }
        return out;
    },
    execute: (state, action) => {
        const actor = action.playerId!;
        const attackerId = action.payload!.attacker as string;
        const targetId = action.payload!.target as string;
        const defenderId = findEntity(state, targetId)!.playerId!;
        const attackerType = getCardBehavior(getGrandArchiveDsl(), findEntity(state, attackerId)!.entity as GACardInstance).type;
        const cleave = isCleaveAttack(state, actor, attackerType);
        const { base, bump } = mintFromSeq(state);
        const combatId = `combat_${base}`;
        // The attack's ordinal THIS TURN, computed at emit time (simultaneity law):
        // stamped into ATTACK_DECLARED so "the Nth attack each turn" triggers read a
        // fixed number rather than racing the counter. Only the turn player attacks.
        const ordinal = (state.counters.attacks_this_turn[actor] ?? 0) + 1;

        const actions: GameAction[] = [
            bump,
            modifyCounter({ counterId: 'attacks_this_turn', playerId: actor, operation: 'add', value: 1 }),
            // "Your champion attacked this turn" (Inspiring Call's cost cut) — only when
            // the champion itself is the attacker, not an ally.
            ...(attackerType === 'champion' ? [modifyCounter({ counterId: 'champion_attacked_this_turn', playerId: actor, operation: 'set', value: true })] : []),
            { type: 'ATTACK_DECLARED', playerId: actor, payload: { playerId: actor, ordinal, attacker: attackerId } },
            modifyEntityCounter({ entityId: attackerId, counterKey: 'rested', operation: 'set', value: true }),
            // The combat data record. Its presence is what routes Main into the
            // detached combat phases at this dispatch's settle (main.next) — the
            // intercept window and priority reset are combat_declaration.onEnter's.
            placeEntity({
                entity: {
                    id: combatId,
                    entityId: 'combat',
                    counters: { attacker: attackerId, target: targetId, defender: defenderId, ...(cleave ? { cleave: true } : {}), ...(action.payload?.weapon ? { weapon: action.payload.weapon as string } : {}) },
                },
                toField: 'combat',
            }),
        ];
        return actions;
    },
};

// ─── Combat choice templates (turn-structure choices, authored directly) ────────

export const combatChoices: Record<string, GACardDef> = {
    intercept: {
        id: 'intercept',
        name: 'Redirect the attack to an Intercept ally?',
        type: 'choice',
        validateAnswer: (state, choice, answer) => {
            const a = (answer ?? {}) as { redirect?: boolean; allyId?: string };
            if (!a.redirect) return true; // decline is always legal (Totality Law)
            const combat = findEntity(state, choice.counters!.combat as string)?.entity as GACardInstance | undefined;
            if (!combat) return 'The combat has already ended.';
            const chooser = choice.counters!.chooser as string;
            const eligible = interceptAllies(state, chooser, combat.counters!.target as string);
            if (!a.allyId || !eligible.some(u => u.id === a.allyId)) return `'${a.allyId}' can't intercept this attack.`;
            return true;
        },
        resolveChoice: (state, choice, answer) => {
            const a = (answer ?? {}) as { redirect?: boolean; allyId?: string };
            if (!a.redirect || !a.allyId) return [];
            // Redirect: the intercepting ally becomes the attack's target.
            return [modifyEntityCounter({ entityId: choice.counters!.combat as string, counterKey: 'target', operation: 'set', value: a.allyId })];
        },
        // ENUMERATE (2026-07-04): decline + one redirect per eligible ally.
        enumerateAnswers: (state, choice, chooserId) => {
            const answers: unknown[] = [{ redirect: false }];
            const combat = findEntity(state, choice.counters!.combat as string)?.entity as GACardInstance | undefined;
            if (combat) {
                for (const ally of interceptAllies(state, chooserId, combat.counters!.target as string)) {
                    answers.push({ redirect: true, allyId: ally.id });
                }
            }
            return answers;
        },
    },
    retaliation: {
        id: 'retaliation',
        name: 'Choose retaliators',
        type: 'choice',
        validateAnswer: (state, choice, answer) => {
            const ids = ((answer ?? {}) as { retaliators?: string[] }).retaliators ?? [];
            if (!Array.isArray(ids)) return 'retaliators must be an array of unit ids.';
            if (new Set(ids).size !== ids.length) return 'A unit cannot retaliate twice.';
            const chooser = choice.counters!.chooser as string;
            const eligible = new Set(eligibleRetaliators(state, chooser).map(u => u.id));
            for (const id of ids) if (!eligible.has(id)) return `'${id}' is not an awake unit that can retaliate.`;
            return true; // an empty list (decline to retaliate) is always legal
        },
        resolveChoice: (state, choice, answer) => {
            const ids = ((answer ?? {}) as { retaliators?: string[] }).retaliators ?? [];
            const actions: GameAction[] = [];
            for (const id of ids) {
                actions.push(modifyEntityCounter({ entityId: id, counterKey: 'rested', operation: 'set', value: true }));
                actions.push(modifyEntityCounter({ entityId: id, counterKey: 'retaliating', operation: 'set', value: true }));
            }
            // The pre-damage response window follows for free: the phase onEnter
            // reset the pass count before this choice froze it at 0, so an all-pass
            // must still happen before combat_retaliation advances to damage.
            return actions;
        },
        // ENUMERATE (2026-07-04): decline + SINGLES (one answer per eligible
        // retaliator) — the client composes multi-retaliator sets and
        // validateAnswer stays the authority (MTG combat-singles convention).
        enumerateAnswers: (state, _choice, chooserId) =>
            [{ retaliators: [] as string[] },
             ...eligibleRetaliators(state, chooserId).map(u => ({ retaliators: [u.id] }))],
    },
};

// ─── Damage pipeline (GA: units take damage as an entity counter) ────────────────

/** GA has no player life total; a hit lands as a relative bump to the target
 *  unit's `damage` counter (champion and ally alike — one damage model). */
function applyGrandArchiveDamage(state: GAState, targetId: string, amount: number, sourceId: string | undefined): GameAction[] {
    if (!findEntity(state, targetId)) return [];
    const actions: GameAction[] = [modifyEntityCounter({ entityId: targetId, counterKey: 'damage', operation: 'add', value: amount })];
    // Remember who dealt this damage: the death SBA reads `last_damager` to stamp
    // the killerId onto ALLY_DIED (the On-Kill event — Lorraine, Blademaster).
    if (sourceId !== undefined) {
        actions.push(modifyEntityCounter({ entityId: targetId, counterKey: 'last_damager', operation: 'set', value: sourceId }));
    }
    return actions;
}

export const damageActions = createDamageActions<GACounters, GAFields, GACardDef, GAEntityDef>(applyGrandArchiveDamage);

/** Pure notification emitted by DECLARE_ATTACK carrying the attacker and the
 *  attack's per-turn ordinal — the event "Nth attack each turn" triggers observe
 *  (Surveillance Stone). No state change (a marker, like MTG's CARD_DRAWN). */
const attackDeclared: GAAction = {
    id: 'ATTACK_DECLARED',
    guard: internalOnly,
    execute: () => [],
};

export const combatActions: Record<string, GAAction> = {
    [declareAttack.id]: declareAttack,
    [attackDeclared.id]: attackDeclared,
};
