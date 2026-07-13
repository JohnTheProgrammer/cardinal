import { GameDefinition, GameState, GameAction, HydratedEntity, Effect } from '@cardinal/engine/engine/types.js';
import { createPriorityPhase, createPriorityAction, foldStatModifiers, modifierAppliesTo, sweepEffects, collectTriggerFirings, sweepGameOver, gameOverError, mintFromSeq, drawTopCard, createSubmitChoiceAction, createDamageActions } from '@cardinal/engine/dsls/shared.js';
import {
    modifyEntityCounter, removeEntity, internalOnly, shuffleField,
    findEntity, getCardBehavior, getBehaviorByTemplateId, shuffle, addModifier, addTrigger,
    removeEffect, addEffect, revealEntity, concealEntity, setEntityVisibility, visibleToOwner, visibleToNone,
} from '@cardinal/engine/engine/index.js';
import { modifyCounter, moveEntity, placeEntity } from './writes.js';
import { MtgInstanceCounters, MtgCostComponents, MtgCardDef, MtgAbilityDef, MtgChoiceDef, MtgEntityDef, MtgCardInstance, MtgEntityInstance, abilityTemplateId, choiceTemplateId, preparedSpellTemplateId, cardKind, PERMANENT_TYPES, isPermanentType, isPermanent, MtgCounters, MtgFields } from './types.js';
import { MtgDsl, getMtgDsl } from './dsl-ref.js';
import { payMana, payTwoPools, planManaPayment, impulsePlayableCard, resolveManaAbility, resolveManaCost, ParsedCost, parseCost, serializeCost, addCosts, reduceGeneric, foldCostReduction, castingCost, computeCastCost, CastCostQuote, MTG_PAYMENT_KINDS, chosenOptions, chosenOptionTargets, chosenMethod, cardColors, gainLife, controlsAnySubtype, graveyardCastPermission, grantedCastActive, stampDeferredCast, manaOptionsFor, graftDonorTemplates, isGraftRecipient, spendAnyColorForAbility, spendAsAnyColor, isCreatureNow, currentSubtypes, currentTypes, transformTo, castProhibitionError, MTG_LIVE_FIELDS, pendingChoice, pendingChoiceError, haltedError, calculatePower, calculateToughness, hasKeyword, targetingRestrictionError, expireSourceNotOnBattlefield, activateProhibitionError, landDropAllowance, canPlayLandsFromGraveyard, availableGraveyardRecast, availableGraveyardRecasters, availableGraveyardLandRecaster, controlsLibraryTopCaster, exileOnDeathEffect, mintAbilityOnStack, postChoice, postUginColoredExile, dealsInStep, anyFirstStrikers, lethalRemaining, attackersNeedingDivision, assignCombatDamage, enterBattlefield, enterBattlefieldReset, registerPrintedAbilities, mintCreatureTokens, mintAttachedToken, prowessKit, swiftspearProwess, monkProwess, emberheartProwess, apnapTriggerActions, emitTriggerSteps, battlefieldTargetType, targetCreatureOrPlayer, targetCreatureOrPlaneswalker, damageAnyTarget, MAX_HAND_SIZE, targetCreature, registerModifier, postPayOrCounter, mintSpellCopiesOnStack, becomeMonarch, planAndPay, wardChallenges, payPools, foldAbilityCostReduction, manaValue, parseTypedPool, serializeTypedPool, eligibleTypedMana, protectionColors, sorcerySpeed, priorityPhase, priorityAction, stackPriorityAction, emptyManaPools, manaStep } from './utils.js';

/**
 * How a confirmed MTG hit lands (the `applyDamageDealt` policy for the shared
 * damage factory): life loss for a player, loyalty loss for a planeswalker
 * (CR 120.3c — never marked as damage), else marked damage on a creature. All
 * RELATIVE writes so batched hits stack. `sourceId` is unused by MTG today.
 */
function applyMtgDamage(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    targetId: string,
    amount: number,
    sourceId: string | undefined,
): GameAction[] {
    // CR 120.8-ish floor: an effect that would deal 0 or less damage deals
    // none — no riders, no marks, no event (a negative-power source's "deals
    // damage equal to its power" arrives here as ≤ 0 after the unclamped
    // fold).
    if (amount <= 0) return [];
    // The source's damage riders (CR 702): lifelink gains its controller the
    // damage dealt — SIMULTANEOUS with the damage, not a trigger, so it lands
    // right here in the same batch; deathtouch marks the victim so the death
    // SBA treats any damage as lethal. The source is still findable even for
    // a resolving spell — its terminal graveyard move applies after these.
    const srcLoc = sourceId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, sourceId) : null;
    const srcInstance = srcLoc?.entity as MtgCardInstance | undefined;
    const lifelinkActions: GameAction[] = [];
    if (srcInstance && hasKeyword(state, srcInstance, 'lifelink')) {
        const controller = (srcInstance.counters?.controller as string | undefined) ?? srcLoc?.playerId;
        if (controller) lifelinkActions.push(...gainLife(state, controller, amount));
    }

    const infect = !!srcInstance && hasKeyword(state, srcInstance, 'infect');
    // "Damage can't be prevented this turn" (Stomp, Impractical Joke) — CR
    // 615.9 / the Questing Beast ruling: an active window switches OFF every
    // prevention effect (protection's damage clause included). Self-expiring by
    // turn-number comparison; > 0 so the 0 default never matches a real turn.
    const preventionOff = (state.turnState.turnNumber > 0
        && (state.counters.damage_prevention_off_turn ?? 0) === state.turnState.turnNumber)
        // Standing "damage can't be prevented" statics (Sunspine Lynx): any
        // battlefield, abilitiesLost-gated — same switch, permanent-anchored.
        || state.players.some(pp => (state.fields.battlefield[pp] || []).some(c =>
            c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).damagePreventionOff === true));
    if (state.players.includes(targetId)) {
        // Protection from everything (The One Ring): all damage to the
        // sheltered player is prevented.
        if (!preventionOff && (state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'protection_everything' && e.targetId === targetId)) {
            return [];
        }
        // Infect (CR 702.90c): damage to a player lands as poison counters
        // (still damage — lifelink and prevention interact normally).
        const hit = infect
            ? modifyCounter({ counterId: 'poison', playerId: targetId, operation: 'add', value: amount })
            : modifyCounter({ counterId: 'health', playerId: targetId, operation: 'add', value: -amount });
        return [hit, ...lifelinkActions];
    }
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targetId);
    if (!loc) return [];
    // Entity-targeted "prevent all damage" rows (Gideon 0) — PREVENTION only,
    // deliberately a DIFFERENT key from protection_everything: protection also
    // forbids targeting (CR 702.16), prevention does not (Gideon stays a legal
    // target; the damage just doesn't happen). Honored unless a
    // prevention-off window/static is up.
    if (!preventionOff && (state.effects ?? []).some(e =>
        e.kind === 'permission' && e.key === 'prevent_all_damage' && e.targetId === targetId)) {
        return [...lifelinkActions];
    }
    if (getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('planeswalker')) {
        return [modifyEntityCounter({ entityId: targetId, counterKey: 'loyalty', operation: 'add', value: -amount }), ...lifelinkActions];
    }
    if (getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('battle')) {
        // CR 310.8: damage to a battle removes that many defense counters.
        return [modifyEntityCounter({ entityId: targetId, counterKey: 'defense', operation: 'add', value: -amount }), ...lifelinkActions];
    }
    // Protection from [color] (CR 702.16e): damage from sources of that
    // color is prevented — UNLESS a "damage can't be prevented" window is up.
    if (srcInstance && !preventionOff) {
        const prot = protectionColors(state, loc.entity as MtgCardInstance);
        if (prot.length > 0) {
            const srcColors = cardColors(getCardBehavior(getMtgDsl(), srcInstance));
            const effective = srcColors.length === 0 ? ['C'] : srcColors;
            if (effective.some(c => prot.includes(c))) return [...lifelinkActions];
        }
        // Protection from your opponents (Figure of Fable's Avatar): damage
        // from any opponent-controlled source is prevented. (Targeting and
        // blocking ride granted hexproof + cantBeBlocked.)
        if ((state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'protection_from_players' && e.targetId === targetId)) {
            const srcController = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, srcInstance.id)?.playerId;
            if (srcController !== undefined && srcController !== loc.playerId) return [...lifelinkActions];
        }
        // Protection from spells that are one or more colors (Emrakul, the
        // Aeons Torn): damage from a colored SPELL source is prevented. A
        // "spell" at damage time is an instant/sorcery on the stack (a burn
        // spell) — NOT a resolved colored creature, so colored CREATURE combat
        // damage still lands. Distinct from the plain protection_from color
        // path above, which is over-broad (it would wrongly stop that combat
        // damage). This qualifier keys strictly on (source is a spell) AND
        // (source is one or more colors).
        if ((state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'protection_from_colored_spells' && e.targetId === targetId)) {
            const sb = getCardBehavior(getMtgDsl(), srcInstance);
            const isColoredSpell = (sb.types.includes('instant') || sb.types.includes('sorcery')) && cardColors(sb).length >= 1;
            if (isColoredSpell) return [...lifelinkActions];
        }
    }
    // Infect (CR 702.90e): damage to a creature lands as -1/-1 counters
    // (negative plus1 — folded at layer 7d) instead of marked damage.
    const actions: GameAction[] = [infect
        ? modifyEntityCounter({ entityId: targetId, counterKey: 'plus1', operation: 'add', value: -amount })
        : modifyEntityCounter({ entityId: targetId, counterKey: 'damage', operation: 'add', value: amount })];
    if (srcInstance && hasKeyword(state, srcInstance, 'deathtouch')) {
        actions.push(modifyEntityCounter({ entityId: targetId, counterKey: 'deathtouched', operation: 'set', value: true }));
    }
    // Damage-source provenance (Etching of Kumano's "dealt damage this turn by
    // a source you controlled"): GATED on a tracksDamageSources static so it is
    // inert (golden-neutral) unless such a card is in play. CSV of controller
    // ids on the victim; cleanup wipes it with the damage marks.
    if (state.players.some(pp => (state.fields.battlefield[pp] || []).some(c =>
        c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).tracksDamageSources === true))) {
        const damagerController = (srcInstance?.counters?.controller as string | undefined) ?? srcLoc?.playerId;
        if (damagerController) {
            const prev = ((loc.entity.counters?.damagedByPlayers as string | undefined) ?? '').split(',').filter(Boolean);
            if (!prev.includes(damagerController)) {
                actions.push(modifyEntityCounter({ entityId: targetId, counterKey: 'damagedByPlayers', operation: 'set', value: [...prev, damagerController].join(',') }));
            }
        }
    }
    return [...actions, ...lifelinkActions];
}

// ─── Enumeration helpers ─────────────────────────────────────────────────────
// Candidate universes for the `enumerate` hooks below. Enumerators OVER-propose
// freely — each action's guard (the same predicate dispatch applies) is the
// sole authority on legality, so these only need to never UNDER-propose for
// the shapes they claim to cover. Known deliberate gap: multi-mode spree
// combinations (e.g. Three Steps Ahead with two modes) are not enumerated —
// single-option shapes only. Clients composing richer casts submit them
// directly; the guard validates as always.

/** Every id a single-target spell/ability could aim at: players, battlefield
 *  permanents, stack objects (counterspell targets), and graveyard cards
 *  (reanimation spells + graveyard-exile abilities like Agatha's Soul Cauldron
 *  and Deathrite Shaman). Enumeration deliberately OVER-produces; each ability's
 *  guard (validateTargets) is the sole authority and filters illegal aims, so a
 *  burn spell never actually offers a graveyard target. */
function enumTargetUniverse(state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): string[] {
    const out: string[] = [...state.players];
    for (const pid of state.players) {
        for (const perm of state.fields.battlefield[pid] || []) {
            // Emblems are battlefield PSEUDO-entities, not permanents (CR 114) —
            // never a legal target. Excluding them here keeps every "target
            // [nonland] permanent" enumerator (Wan Shi Tong, removal, bounce…)
            // from ever offering an emblem, systemically.
            if (getCardBehavior(getMtgDsl(), perm).types.includes('emblem')) continue;
            out.push(perm.id);
        }
    }
    for (const obj of state.fields.stack || []) out.push(obj.id);
    for (const pid of state.players) {
        for (const card of state.fields.graveyard[pid] || []) out.push(card.id);
    }
    return out;
}

/** A representative concrete payment for a method's non-mana components:
 *  the FIRST matching cards/permanents, in zone order. Enumeration offers
 *  one payable shape per method; clients compose richer payments and the
 *  guard validates any composition (same contract as spree modes). Null when
 *  the components cannot be paid at all. */
function representativePayment(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    castingCardId: string,
    cost: MtgCostComponents
): Record<string, unknown> | null {
    const payment: Record<string, unknown> = {};
    if (cost.exileFromHand) {
        const spec = cost.exileFromHand;
        const picks = (state.fields.hand[pid] || []).filter(c => c.id !== castingCardId
            && (!spec.colors || cardColors(getCardBehavior(getMtgDsl(), c)).some(x => spec.colors!.includes(x))))
            .slice(0, spec.count);
        if (picks.length < spec.count) return null;
        payment.exileFromHand = picks.map(c => c.id);
    }
    for (const key of ['sacrifice', 'returnToHand'] as const) {
        const spec = cost[key];
        if (!spec) continue;
        const picks = (state.fields.battlefield[pid] || []).filter(c => {
            const b = getCardBehavior(getMtgDsl(), c);
            if (spec.subtype && !(b.subtypes ?? []).includes(spec.subtype)) return false;
            if ('type' in spec && spec.type && !b.types.includes(spec.type)) return false;
            return true;
        }).slice(0, spec.count);
        if (picks.length < spec.count) return null;
        payment[key] = picks.map(c => c.id);
    }
    if (cost.exileFromGraveyard) {
        const spec = cost.exileFromGraveyard;
        // "exile OTHER cards from your graveyard" — exclude the casting card;
        // the first `count` are representative (clients compose a minTypes-
        // satisfying set and the guard validates it).
        const picks = (state.fields.graveyard[pid] || []).filter(c => c.id !== castingCardId).slice(0, spec.count);
        if (picks.length < spec.count) return null;
        payment.exileFromGraveyard = picks.map(c => c.id);
    }
    if (cost.discard) {
        // Discard `count` cards from hand matching `type` (retrace's "discard a
        // land"). Never the casting card (it's leaving for the stack).
        const spec = cost.discard;
        const picks = (state.fields.hand[pid] || []).filter(c => c.id !== castingCardId
            && (!spec.type || getCardBehavior(getMtgDsl(), c).types.includes(spec.type)))
            .slice(0, spec.count);
        if (picks.length < spec.count) return null;
        payment.discard = picks.map(c => c.id);
    }
    return payment;
}

/** A representative set of untapped creatures whose crew-power (printed power +
 *  a Pilot's crewBonus) reaches `totalPower` — greedy, biggest first, excluding
 *  the Vehicle/Mount itself (`sourceId`). null when the board can't pay it.
 *  The client re-picks which creatures tap; this only has to prove payability
 *  so the offer survives the guard-filter. */
function representativeTapCreatures(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    totalPower: number,
    sourceId: string
): string[] | null {
    const ranked = (state.fields.battlefield[pid] || [])
        .filter(c => c.id !== sourceId && isCreatureNow(state, c) && !c.counters?.tapped)
        .map(c => ({ id: c.id, power: calculatePower(state, c) + ((getCardBehavior(getMtgDsl(), c).crewBonus as number | undefined) ?? 0) }))
        .sort((a, b) => b.power - a.power);
    const picks: string[] = [];
    let sum = 0;
    for (const c of ranked) {
        if (sum >= totalPower) break;
        picks.push(c.id);
        sum += c.power;
    }
    return sum >= totalPower ? picks : null;
}

// Zone a chosen-id payment kind draws its candidates from. Kinds absent here are
// either auto-paid (mana/life/removeSourceCounter — no chosen list) or the
// threshold-based tapCreatures (handled bespoke above).
const ABILITY_PAY_ZONE: Record<string, 'battlefield' | 'hand' | 'graveyard'> = {
    sacrifice: 'battlefield', returnToHand: 'battlefield', tapPermanents: 'battlefield',
    removePlus1Among: 'battlefield',
    discard: 'hand', exileFromHand: 'hand', exileFromGraveyard: 'graveyard',
};

/** A representative chosen-id set for one exact-count payment kind, built by
 *  probing the ACTUAL payment validator (never re-deriving its filters) so the
 *  result is guaranteed to satisfy the ACTIVATE_ABILITY guard. Greedy: keep any
 *  id that passes the kind's own per-element check (its count-1 form), and stop
 *  the moment the accumulated set validates in full — so it handles count-1
 *  (Goblin Bombardment) and count-N (Psychic Frog's exile-three) alike, and a
 *  leading wrong-type candidate can't block a later legal one. null ⇒ the board
 *  can't pay it. Mirrors the guard's `withSource` injection for `sacrifice`. */
function representativeChosenPayment(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    kind: string,
    params: Record<string, unknown>,
    sourceId: string
): string[] | null {
    const behav = MTG_PAYMENT_KINDS[kind];
    const zone = ABILITY_PAY_ZONE[kind];
    if (!behav || !zone) return null; // unhandled chosen-id kind — let the guard filter
    const withSource = kind === 'sacrifice' ? { ...params, sourceId } : params;
    const single = { ...withSource, count: 1 };
    const pool = (state.fields[zone]?.[pid] || []).filter(c => c.entityId !== '').map(c => c.id);
    const picks: string[] = [];
    for (const id of pool) {
        const trial = [...picks, id];
        if (behav.validate(state, pid, withSource, trial, {}) === true) return trial;
        // element-good: this id clears the kind's per-element filters on its own.
        if (behav.validate(state, pid, single, [id], {}) === true) picks.push(id);
    }
    return behav.validate(state, pid, withSource, picks, {}) === true ? picks : null;
}

/** Representative non-mana payment for an activated ability's costComponents —
 *  the ACTIVATE_ABILITY sibling of representativePayment. `{}` when nothing needs
 *  composing; null when a component can't be paid (so the caller drops the
 *  offer). Auto-paid kinds (mana/life/removeSourceCounter — the guard validates
 *  them with no chosen list) are skipped; tapCreatures is threshold-based; every
 *  other kind routes through the validator-driven picker. */
function representativeAbilityPayment(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    template: MtgCardDef,
    sourceId: string
): Record<string, unknown> | null {
    const cc = template.costComponents;
    if (!cc) return {};
    const payment: Record<string, unknown> = {};
    for (const [kind, params] of Object.entries(cc)) {
        if (kind === 'mana' || kind === 'life' || kind === 'removeSourceCounter') continue;
        if (kind === 'tapCreatures') {
            const picks = representativeTapCreatures(state, pid, (params as { totalPower: number }).totalPower, sourceId);
            if (picks === null) return null;
            payment.tapCreatures = picks;
            continue;
        }
        const picks = representativeChosenPayment(state, pid, kind, params as Record<string, unknown>, sourceId);
        if (picks === null) return null;
        payment[kind] = picks;
    }
    return payment;
}

/** Single-target-or-untargeted CAST_SPELL payload shapes for one card. */
function enumCastShapes(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    card: MtgCardInstance
): Record<string, unknown>[] {
    const behavior = getCardBehavior(getMtgDsl(), card);
    if (!behavior.validateCast) return [];
    const universe = enumTargetUniverse(state);
    const shapes: Record<string, unknown>[] = [{ cardId: card.id, targets: [] }];
    // only targeting spells get target shapes — the guard tolerates stray
    // targets on untargeted spells, so without this filter every Opt would
    // "offer" a dozen meaningless aimed casts
    if (behavior.validateTargets) {
        // Multi-target casts (targetArity, types.ts): offers stay SINGLES but
        // carry the arity stamp so the client composes the full declaration.
        const arity = behavior.targetArity
            ? { maxTargets: behavior.targetArity.max, ...(behavior.targetArity.min ? { minTargets: behavior.targetArity.min } : {}) }
            : {};
        for (const t of universe) shapes.push({ cardId: card.id, targets: [t], ...arity });
    }
    for (const [key, opt] of Object.entries(behavior.optionalCosts?.options ?? {})) {
        if (opt.targets && opt.targets.min > 0) {
            for (const t of universe) {
                shapes.push({ cardId: card.id, targets: [t], options: [key], optionTargets: { [key]: [t] } });
            }
        } else if (behavior.validateTargets) {
            // The option adds no target of its own but the SPELL targets
            // (kicked Burst Lightning): cross the option with every spell
            // target — without this, the only kicked shape would be an
            // untargeted one that validateTargets rejects, and the kicker
            // would never surface as an offer.
            for (const t of universe) {
                shapes.push({ cardId: card.id, targets: [t], options: [key] });
            }
        } else {
            shapes.push({ cardId: card.id, targets: [], options: [key] });
        }
    }
    // Omniscience (freeHandCasts): a hand card ALSO offers the free method
    // beside its normal-cost shapes — the printed "may" is a real choice.
    if ((state.fields.battlefield[pid] || []).some(c =>
        c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).freeHandCasts === true)
        && (state.fields.hand[pid] || []).some(c => c.id === card.id)) {
        if (behavior.validateTargets) {
            for (const t of universe) shapes.push({ cardId: card.id, targets: [t], method: 'omniscience' });
        } else {
            shapes.push({ cardId: card.id, targets: [], method: 'omniscience' });
        }
    }
    // Casting-method shapes: one representative payment per alternate cost
    // (availability/payability is the guard's call — over-proposing is fine).
    for (const [key, alt] of Object.entries(behavior.alternateCosts ?? {})) {
        const payment = representativePayment(state, pid, card.id, alt.cost);
        if (!payment) continue;
        if (behavior.validateTargets) {
            for (const t of universe) shapes.push({ cardId: card.id, targets: [t], method: key, payment });
        } else {
            shapes.push({ cardId: card.id, targets: [], method: key, payment });
        }
    }
    // Phyrexian pips: also offer the all-life payment (k=0 is the base shape;
    // clients compose intermediate splits).
    const phy = parseCost(behavior.manaCost ?? '').phyrexian?.length ?? 0;
    if (phy > 0) {
        if (behavior.validateTargets) {
            for (const t of universe) shapes.push({ cardId: card.id, targets: [t], payment: { phyrexianLife: phy } });
        } else {
            shapes.push({ cardId: card.id, targets: [], payment: { phyrexianLife: phy } });
        }
    }
    // Additional (non-mana) costs are paid ON TOP of the normal cost (Tinker's
    // "sacrifice an artifact"; escape's graveyard exile) — unlike an alternate
    // cost, which is its own method shape. Merge one representative payment into
    // EVERY shape; without this, no shape carries payment.sacrifice/… and the
    // guard rejects them all, so the spell is silently uncastable. If the added
    // cost can't be paid, the spell genuinely can't be cast — offer no shapes.
    // (`life` isn't a payment-id component; a "pay X life" cost rides payload.x,
    // handled by the X block below.)
    if (behavior.additionalCost) {
        const { life: _life, ...idCosts } = behavior.additionalCost;
        const addl = representativePayment(state, pid, card.id, idCosts);
        if (!addl) return [];
        if (Object.keys(addl).length > 0) {
            for (const s of shapes) s.payment = { ...(s.payment as Record<string, unknown> | undefined), ...addl };
        }
    }
    // X spells: the guard demands an explicit payload.x, so shapes without one
    // never survive — cross every shape with representative x values (0 and 1).
    // Clients compose larger X by probing (same contract as spree modes/payments).
    // Also fires for a "pay X life" additional cost (Toxic Deluge) with no mana X.
    if (/X/.test(behavior.manaCost ?? '') || behavior.additionalCost?.life === 'X') {
        for (const s of [...shapes]) shapes.push({ ...s, x: 0 }, { ...s, x: 1 });
    }
    // Divided-damage spells (Pyrokinesis): the guard demands a payload.division
    // mapping every announced target to ≥1 summing to the total — a shape without
    // one NEVER survives, so a division spell (including its free pitch method)
    // would be silently unofferable, like the X gap above. Stamp a representative
    // division onto every targeted shape: the whole total on the first target
    // (clients compose richer splits across multiple targets, guard validates).
    // Untargeted shapes (the base {targets:[]}) can't satisfy validateTargets and
    // are guard-dropped regardless, so we leave them division-less.
    if (behavior.damageDivision) {
        const total = behavior.damageDivision.total;
        for (const s of shapes) {
            const t = s.targets as string[] | undefined;
            if (t && t.length > 0) s.division = { [t[0]!]: total };
        }
    }
    return shapes;
}

/** Methods under which `card` (sitting in `pid`'s GRAVEYARD) may be cast right
 *  now — the enumeration mirror of `locateCastableCard`'s graveyard ladder, so
 *  the enumerator offers exactly the (card, method) casts the guard accepts.
 *  Each entry names the method to stamp (`method` absent = a normal-cost cast
 *  under a blanket permission like Yawgmoth's Will → the guard's `default`
 *  arm) and, for methods with a non-mana cost (escape's graveyard exile), a
 *  representative payment; the guard verifies the mana half itself, so an
 *  unpayable-mana offer is filtered out downstream (parity holds). Predicates
 *  are read from the SAME helpers the guard uses (availableGraveyardRecasters, isPermanent,
 *  manaValue, grantedCastActive, graveyardCastPermission, grantsGraveyardEscape,
 *  grantsRetracePermanents) so the two never drift. Breach (exile three) and
 *  retrace (discard a land) prices its non-mana half by reconstructing the same
 *  cost component computeCastCost synthesizes and running it through
 *  representativePayment (which now handles `discard`). */
function graveyardCastMethods(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    card: MtgCardInstance
): { method?: string; payment?: Record<string, unknown> }[] {
    const behavior = getCardBehavior(getMtgDsl(), card);
    const out: { method?: string; payment?: Record<string, unknown> }[] = [];
    const seen = new Set<string>();
    const add = (method: string | undefined, payment?: Record<string, unknown>): void => {
        const k = method ?? '';
        if (seen.has(k)) return;
        seen.add(k);
        out.push({ ...(method ? { method } : {}), ...(payment && Object.keys(payment).length ? { payment } : {}) });
    };
    const yourTurn = pid === state.turnState.activePlayerId;
    // Printed flashback/escape: the method's cost lives in an alternateCosts
    // entry, so representativePayment prices its non-mana half (escape's exile).
    const gcMethod = behavior.graveyardCasting?.method;
    if (gcMethod) {
        const alt = behavior.alternateCosts?.[gcMethod];
        const payment = alt ? representativePayment(state, pid, card.id, alt.cost) : {};
        if (payment) add(gcMethod, payment);
    }
    // Generic once-per-turn graveyard recast (the `graveyardRecast` flag):
    // Lurrus 'dreamden' (MV≤2), Serra 'paragon' (MV≤3), any future card. Each
    // available recaster offers its own method for a permanent within its MV
    // cap, at the normal cost.
    if (yourTurn && isPermanent(behavior)) {
        for (const recaster of availableGraveyardRecasters(state, pid)) {
            const gr = getCardBehavior(getMtgDsl(), recaster).graveyardRecast!;
            if (manaValue(behavior) <= gr.maxManaValue) add(gr.method);
        }
    }
    // Granted stamp (Snapcaster Mage & friends).
    if (grantedCastActive(state, card)) add((card.counters?.grantedCastMethod as string | undefined) ?? 'granted');
    // Lier: every instant/sorcery in YOUR graveyard has flashback at its
    // printed mana cost while you control the granter (destination exile —
    // stamped at cast time).
    if ((behavior.types.includes('instant') || behavior.types.includes('sorcery'))
        && (state.fields.battlefield[pid] || []).some(c =>
            c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).grantsInstantSorceryFlashback === true)) {
        add('lier_flashback');
    }
    // Underworld Breach: any NONLAND card, normal cost + exile three OTHER
    // graveyard cards, while you control a grantsGraveyardEscape permanent.
    if (!behavior.types.includes('land')
        && (state.fields.battlefield[pid] || []).some(c => getCardBehavior(getMtgDsl(), c).grantsGraveyardEscape)) {
        const payment = representativePayment(state, pid, card.id, { exileFromGraveyard: { count: 3 } });
        if (payment) add('breach', payment);
    }
    // Retrace (normal cost + discard a land): Wrenn & Six's emblem lets
    // instants/sorceries retrace (a persistent permission row); Six itself lets
    // nonland PERMANENTS retrace during your turn (a battlefield grant).
    const retracePermission = (behavior.types.includes('instant') || behavior.types.includes('sorcery'))
        && (state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'retrace' && e.targetId === pid);
    const retracePermanents = yourTurn && isPermanent(behavior) && !behavior.types.includes('land')
        && (state.fields.battlefield[pid] || []).some(c => getCardBehavior(getMtgDsl(), c).grantsRetracePermanents);
    if (retracePermission || retracePermanents) {
        const payment = representativePayment(state, pid, card.id, { discard: { count: 1, type: 'land' } });
        if (payment) add('retrace', payment);
    }
    // Yawgmoth's Will: any card, normal cost — method-less shape hits the guard's
    // blanket-permission arm (locateCastableCard's final `graveyardCastPermission`).
    if (graveyardCastPermission(state, pid)) add(undefined);
    return out;
}

/** CAST_SPELL shapes for a graveyard card under ONE forced method (from
 *  {@link graveyardCastMethods}). Mirrors enumCastShapes' target/option/
 *  additional-cost/X crossing, but every shape carries the forced method +
 *  payment — never a method-less base shape (which the guard's graveyard ladder
 *  would reject unless a blanket permission is active, and that case is emitted
 *  with `method` absent on purpose). It omits enumCastShapes' alternateCosts and
 *  phyrexian branches: the method IS the alternate cost here, enumerated once
 *  per accepted method by the caller. */
function enumGraveyardCastShapes(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    card: MtgCardInstance,
    forced: { method?: string; payment?: Record<string, unknown> }
): Record<string, unknown>[] {
    const behavior = getCardBehavior(getMtgDsl(), card);
    if (!behavior.validateCast) return [];
    const universe = enumTargetUniverse(state);
    const base: Record<string, unknown> = { cardId: card.id, targets: [] };
    if (forced.method) base.method = forced.method;
    if (forced.payment) base.payment = forced.payment;
    const shapes: Record<string, unknown>[] = [{ ...base }];
    if (behavior.validateTargets) {
        for (const t of universe) shapes.push({ ...base, targets: [t] });
    }
    for (const [key, opt] of Object.entries(behavior.optionalCosts?.options ?? {})) {
        if (opt.targets && opt.targets.min > 0) {
            for (const t of universe) shapes.push({ ...base, targets: [t], options: [key], optionTargets: { [key]: [t] } });
        } else if (behavior.validateTargets) {
            for (const t of universe) shapes.push({ ...base, targets: [t], options: [key] });
        } else {
            shapes.push({ ...base, targets: [], options: [key] });
        }
    }
    // Printed additional (non-mana) costs still apply on a graveyard cast; merge
    // one representative payment into every shape (on top of the forced method's).
    if (behavior.additionalCost) {
        const { life: _life, ...idCosts } = behavior.additionalCost;
        const addl = representativePayment(state, pid, card.id, idCosts);
        if (!addl) return [];
        if (Object.keys(addl).length > 0) {
            for (const s of shapes) s.payment = { ...(s.payment as Record<string, unknown> | undefined), ...addl };
        }
    }
    if (/X/.test(behavior.manaCost ?? '') || behavior.additionalCost?.life === 'X') {
        for (const s of [...shapes]) shapes.push({ ...s, x: 0 }, { ...s, x: 1 });
    }
    return shapes;
}

/**
 * Where may this card be cast from, and is the announced method legal there?
 * Hand: anything. Exile: impulse permissions (normal costs) or granted-cast
 * stamps (madness window, Dauthi's free play). Graveyard: printed
 * graveyardCasting (flashback/escape), a granted stamp (Snapcaster), blanket
 * Breach escape (a controlled grantsGraveyardEscape permanent), or a blanket
 * permission row (Yawgmoth's Will — any method). Returns the instance or an
 * error string.
 */
function locateCastableCard(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    cardId: string,
    method: string | undefined
): MtgCardInstance | string {
    const inHand = (state.fields.hand[pid] || []).find(c => c.id === cardId);
    if (inHand) return inHand;
    const viaImpulse = impulsePlayableCard(state, pid, cardId);
    if (viaImpulse) return viaImpulse;

    const m = method ?? 'default';
    // Exile partitions are per-OWNER: a stolen card (Dauthi's heist) sits in
    // its owner's exile, castable by whoever the grant names.
    for (const p of state.players) {
        const inExile = (state.fields.exile[p] || []).find(c => c.id === cardId);
        if (!inExile) continue;
        // An adventure "goes on an adventure": the creature face is castable
        // from exile by its adventurer, any later turn, at the printed cost.
        if (inExile.counters?.adventurePlayableBy === pid) {
            return m === 'default' ? inExile
                : `'${inExile.name}' returns from its adventure with its printed cost (default method).`;
        }
        if (!grantedCastActive(state, inExile)) break;
        const beneficiary = (inExile.counters?.impulsePlayableBy as string | undefined) ?? p;
        if (beneficiary !== pid) break;
        const wanted = (inExile.counters?.grantedCastMethod as string | undefined) ?? 'granted';
        return m === wanted ? inExile
            : `'${inExile.name}' may only be cast with method '${wanted}' right now.`;
    }

    // Weathered Runestone lockdown gate — ONE static check ahead of BOTH
    // hidden-zone cast routes (library-top casters and every graveyard
    // method/permission below).
    const gyLibLocked = state.players.some(pp => (state.fields.battlefield[pp] || []).some(c =>
        c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).graveyardLibraryLockdown === true));

    // castFromLibraryTop (Bolas's Citadel): the TOP of your library is castable
    // (life for mana) while you control a permanent granting the named method.
    if (controlsLibraryTopCaster(state, pid, m)) {
        const top = (state.fields.deck[pid] || [])[0];
        if (!top || top.id !== cardId) return `'${cardId}' is not the top card of your library.`;
        if (gyLibLocked) return `'${top.name}' cannot be cast from your library (a lockdown static is on the battlefield).`;
        return top;
    }

    const inGY = (state.fields.graveyard[pid] || []).find(c => c.id === cardId);
    if (inGY && gyLibLocked) {
        return `'${inGY.name}' cannot be cast from your graveyard (a lockdown static is on the battlefield).`;
    }
    if (inGY) {
        const behavior = getCardBehavior(getMtgDsl(), inGY);
        if (behavior.graveyardCasting && m === behavior.graveyardCasting.method) return inGY;
        // Generic once-per-turn graveyard recast (the `graveyardRecast` flag):
        // once during each of your turns, a permanent spell with mana value ≤
        // the recaster's cap from your graveyard. Lurrus ('dreamden', MV≤2),
        // Serra ('paragon', MV≤3, shares its latch with the land play), any
        // future card. The latch rides the recaster (activations_<method>).
        if (m !== 'default' && (availableGraveyardRecast(state, pid, m)
            || (state.fields.battlefield[pid] || []).some(c =>
                c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).graveyardRecast?.method === m))) {
            const recaster = availableGraveyardRecast(state, pid, m);
            if (!recaster) {
                // Present but unavailable: off-turn, or the latch is spent.
                return pid !== state.turnState.activePlayerId
                    ? 'That graveyard recast is only available during your own turn.'
                    : "That recast has already been used this turn.";
            }
            const gr = getCardBehavior(getMtgDsl(), recaster).graveyardRecast!;
            if (!isPermanent(behavior)) return `'${inGY.name}' is not a permanent card.`;
            if (manaValue(behavior) > gr.maxManaValue) return `'${inGY.name}' has mana value greater than ${gr.maxManaValue}.`;
            return inGY;
        }
        if (grantedCastActive(state, inGY)
            && m === ((inGY.counters?.grantedCastMethod as string | undefined) ?? 'granted')) return inGY;
        if (m === 'breach'
            && (state.fields.battlefield[pid] || []).some(c => getCardBehavior(getMtgDsl(), c).grantsGraveyardEscape)
            && !behavior.types.includes('land')) return inGY;
        // Lier's blanket flashback: instants/sorceries at their mana cost.
        if (m === 'lier_flashback'
            && (behavior.types.includes('instant') || behavior.types.includes('sorcery'))
            && (state.fields.battlefield[pid] || []).some(c =>
                c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).grantsInstantSorceryFlashback === true)) {
            return inGY;
        }
        // Wrenn and Six's emblem: instants/sorceries retrace from the yard.
        if (m === 'retrace'
            && (behavior.types.includes('instant') || behavior.types.includes('sorcery'))
            && (state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'retrace' && e.targetId === pid)) {
            return inGY;
        }
        // Six: DURING YOUR TURN, nonland permanent cards retrace while you
        // control a Six (the breach-check shape — a battlefield grant + card
        // filter, no persistent permission row since the grant is conditional).
        if (m === 'retrace'
            && isPermanent(behavior) && !behavior.types.includes('land')
            && pid === state.turnState.activePlayerId
            && (state.fields.battlefield[pid] || []).some(c => getCardBehavior(getMtgDsl(), c).grantsRetracePermanents)) {
            return inGY;
        }
        if (graveyardCastPermission(state, pid)) return inGY; // Will: any method
        return `'${inGY.name}' cannot be cast from your graveyard right now.`;
    }
    return `Card '${cardId}' is not in player '${pid}' hand (or castable from exile/graveyard).`;
}

// ─── CAST_SPELL.execute seams ────────────────────────────────────────────────
// Pure structural decomposition of the CAST_SPELL executor. Each helper owns one
// contiguous emission block; the executor threads them in the golden-locked order.

/**
 * payAndTap — payment, tap-plan, and pool bookkeeping for one cast.
 * Pays the non-mana cost components, taps the mana plan's sources, and settles
 * the effective floating pools (most-restricted first: legendary, creature,
 * artifact, the ungated-but-tagged haste pool, then general). Returns the delta
 * fragments in emission order: `payActions` (components), `tapActions` (source
 * taps), and `poolActions` — the contiguous pool-settle block (floating_mana
 * counters + the payment-derived cantBeCountered / gainsHaste stamps + the
 * Converge/pips colorsSpent stamps).
 */
function payAndTap(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    card: MtgCardInstance,
    behavior: MtgCardDef,
    quote: CastCostQuote,
    payment: Record<string, unknown>,
    cardId: string,
    /** Manual payment (batch 6 C): mirror of the guard's poolsOnly — the plan
     *  must not tap sources; the guard already proved the float covers it. */
    poolsOnly = false,
): { payActions: GameAction[]; tapActions: GameAction[]; poolActions: GameAction[] } {
    const payActions: GameAction[] = [];
    for (const comp of quote.components) {
        payActions.push(...MTG_PAYMENT_KINDS[comp.kind]!.pay(state, pid, comp.params, payment[comp.kind]));
    }
    // Black Widow any-color grant (mirror of the guard): colored pips
    // → generic so off-color mana pays for the impulse cast.
    const cost = card.counters?.castAnyColor ? spendAsAnyColor(quote.mana) : quote.mana;
    const isCreature = behavior.types.includes('creature');
    const isArtifact = behavior.types.includes('artifact');
    const isLegendary = behavior.supertypes?.includes('Legendary') === true;
    const pool = state.counters.floating_mana[pid] ?? '';
    const restrictedPool = isCreature
        ? (state.counters.floating_mana_restricted[pid] ?? '') : '';
    // Cavern's typed pool: symbols whose type this creature spell carries.
    const typedCsv = state.counters.floating_mana_typed[pid] ?? '';
    const typedPool = isCreature ? eligibleTypedMana(typedCsv, behavior.subtypes ?? []) : '';
    const artifactPool = isArtifact
        ? (state.counters.floating_mana_artifact[pid] ?? '') : '';
    const legendaryPool = isLegendary
        ? (state.counters.floating_mana_legendary[pid] ?? '') : '';
    // Arena of Glory's haste-rider mana pays for anything (no gate),
    // so it always joins the pools; it's spent before the general
    // pool so a creature spell soaks it up (and thus gains haste).
    const hastePool = state.counters.floating_mana_haste[pid] ?? '';
    // guard proved a plan exists; recompute it (same pure inputs →
    // same plan), tap its sources, and pay from the effective pools
    const plan = planManaPayment(state, pid, cost, { forSpell: true, poolsOnly, forCreatureSpell: isCreature, forArtifactSpell: isArtifact, forLegendarySpell: isLegendary, forSubtypes: behavior.subtypes ?? [] })!;
    let effectiveGeneral = pool;
    let effectiveTyped = typedPool;
    let effectiveRestricted = restrictedPool;
    let effectiveArtifact = artifactPool;
    let effectiveLegendary = legendaryPool;
    const tapActions: GameAction[] = [];
    let typedUncounterable = false; // Cavern of Souls: plan-tap provenance
    for (const tap of plan.taps) {
        tapActions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
        if (tap.restriction === 'creature') effectiveRestricted += tap.produces;
        else if (tap.restriction === 'chosenType') effectiveTyped += tap.produces;
        else if (tap.restriction === 'artifact') effectiveArtifact += tap.produces;
        else if (tap.restriction === 'legendary') effectiveLegendary += tap.produces;
        else effectiveGeneral += tap.produces;
        const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, tap.permanentId);
        if (srcLoc && getCardBehavior(getMtgDsl(), srcLoc.entity as MtgCardInstance).typedUncounterableMana === true) {
            const chosen = srcLoc.entity.counters?.chosenType as string | undefined;
            if (chosen && behavior.types.includes('creature') && (behavior.subtypes ?? []).includes(chosen)) {
                typedUncounterable = true;
            }
        }
    }
    // Ordered pools, most-restricted first (payPools). Cavern's typed mana
    // is the narrowest (one creature TYPE), then legendary (Delighted
    // Halfling), then creature, artifact, then the ungated-but-tagged haste
    // pool, then general.
    const pools = payPools([effectiveTyped, effectiveLegendary, effectiveRestricted, effectiveArtifact, hastePool, effectiveGeneral], cost)!;
    const paid = { typed: pools[0]!, legendary: pools[1]!, restricted: pools[2]!, artifact: pools[3]!, haste: pools[4]!, general: pools[5]! };
    const remaining = paid.general;
    // If haste-rider mana was spent on a creature spell, that
    // creature enters with haste until end of turn (stamped on the
    // spell; enterBattlefield reads it on resolution).
    const hasteSpent = isCreature && hastePool.length > paid.haste.length;
    // Delighted Halfling: any spend of legendary-restricted mana on
    // this (necessarily legendary) spell makes it uncounterable.
    const legendarySpent = effectiveLegendary.length > paid.legendary.length;
    // Cavern: any spend of chosen-type mana on this (necessarily matching)
    // spell makes it uncounterable — floated or plan-tapped alike.
    if (effectiveTyped.length > paid.typed.length) typedUncounterable = true;
    // Converge: distinct WUBRG colors among the mana actually
    // spent (multiset diff of the effective pools).
    const colorsSpentActions: GameAction[] = [];
    if (behavior.tracksColorsSpent) {
        const before = (effectiveTyped + effectiveLegendary + effectiveRestricted + effectiveArtifact + effectiveGeneral).split('');
        for (const ch of (paid.typed + paid.legendary + paid.restricted + paid.artifact + paid.general)) {
            const i = before.indexOf(ch);
            if (i !== -1) before.splice(i, 1);
        }
        // After the diff loop, `before` holds exactly the mana
        // chars that were SPENT. colorsSpent = distinct WUBRG
        // count (Converge); pipsSpent = the raw colored multiset
        // (Vibrance/Wistfulness: "if {R}{R} was spent to cast it").
        const spentColored = before.filter(ch => 'WUBRG'.includes(ch));
        const colors = new Set(spentColored);
        colorsSpentActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'colorsSpent', operation: 'set', value: colors.size }));
        colorsSpentActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'pipsSpent', operation: 'set', value: spentColored.sort().join('') }));
    }
    // Typed-pool writeback (Cavern): pool[0] was floatedEligible + plan-tap
    // production; paid.typed is the surviving multiset. Survivors are
    // attributed back to the FLOATED entries in order (max preservation);
    // any overflow (unconsumed tap production) joins the first eligible
    // entry. Ineligible entries (other types) are untouched.
    const typedWriteback: GameAction[] = [];
    if (isCreature && (typedPool !== '' || effectiveTyped.length > typedPool.length)) {
        const entries = parseTypedPool(typedCsv);
        const subtypes = behavior.subtypes ?? [];
        let pot = paid.typed.split('');
        for (const e of entries) {
            if (!subtypes.includes(e.type)) continue;
            const cap = e.symbols.length;
            e.symbols = pot.splice(0, cap).join('');
        }
        if (pot.length > 0) {
            const home = entries.find(e => subtypes.includes(e.type));
            if (home) home.symbols += pot.join('');
            else if (subtypes.length > 0) entries.push({ type: subtypes[0]!, symbols: pot.join('') });
        }
        const next = serializeTypedPool(entries);
        if (next !== typedCsv) {
            typedWriteback.push(modifyCounter({ counterId: 'floating_mana_typed', playerId: pid, operation: 'set', value: next }));
        }
    }
    const poolActions: GameAction[] = [
        modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: remaining }),
        ...typedWriteback,
        ...(restrictedPool !== paid.restricted
            ? [modifyCounter({ counterId: 'floating_mana_restricted', playerId: pid, operation: 'set', value: paid.restricted })]
            : []),
        ...(artifactPool !== paid.artifact
            ? [modifyCounter({ counterId: 'floating_mana_artifact', playerId: pid, operation: 'set', value: paid.artifact })]
            : []),
        ...(legendaryPool !== paid.legendary
            ? [modifyCounter({ counterId: 'floating_mana_legendary', playerId: pid, operation: 'set', value: paid.legendary })]
            : []),
        ...(hastePool !== paid.haste
            ? [modifyCounter({ counterId: 'floating_mana_haste', playerId: pid, operation: 'set', value: paid.haste })]
            : []),
        ...(legendarySpent || typedUncounterable
            ? [modifyEntityCounter({ entityId: cardId, counterKey: 'cantBeCountered', operation: 'set', value: true })]
            : []),
        ...(hasteSpent
            ? [modifyEntityCounter({ entityId: cardId, counterKey: 'gainsHaste', operation: 'set', value: true })]
            : []),
        // Persist cast-time choices on the instance — read back (and
        // re-validated) at resolution.
        ...colorsSpentActions,
    ];
    return { payActions, tapActions, poolActions };
}

/**
 * castStampActions — the persisted cast-time instance stamps read back at
 * resolution: chosen options / modal selections, method, X, the consumed
 * window stamp, the generic graveyard-recast latch + Serra rider, damage
 * division, rebound, necromancy's cast-speed flag, and zone provenance /
 * destination override. Returns them in the executor's emission order
 * (optionActions then methodActions, which are contiguous there).
 */
function castStampActions(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    card: MtgCardInstance,
    cardId: string,
    behavior: MtgCardDef,
    action: GameAction,
    quote: CastCostQuote,
    fromZone: string,
    options: string[],
): GameAction[] {
    const stampActions: GameAction[] = behavior.optionalCosts ? [
        modifyEntityCounter({ entityId: cardId, counterKey: 'options', operation: 'set', value: options.join(',') }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'optionTargets', operation: 'set', value: JSON.stringify(action.payload!.optionTargets ?? {}) }),
    ] : [];
    // Repeated-modal selections persisted for resolution (the Confluences).
    if (behavior.modal) {
        const modes = (action.payload!.modes as string[] | undefined) ?? [];
        stampActions.push(
            modifyEntityCounter({ entityId: cardId, counterKey: 'modes', operation: 'set', value: modes.join(',') }),
            modifyEntityCounter({ entityId: cardId, counterKey: 'modeTargets', operation: 'set', value: JSON.stringify(action.payload!.modeTargets ?? modes.map(() => null)) }),
        );
    }

    // Method persisted only for cards that HAVE methods (keeps
    // every pre-cube card's delta stream unchanged); read back by
    // chosenMethod() ("countered this way" riders).
    if (behavior.alternateCosts) {
        stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'method', operation: 'set', value: quote.method }));
    }
    // X persists like targets/options — read back at resolution
    // (Toxic Deluge's -X/-X). Only when announced, so every
    // X-less card's delta stream is unchanged.
    if (typeof action.payload!.x === 'number') {
        stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'x', operation: 'set', value: action.payload!.x }));
    }
    // A window cast consumes its one-shot stamp.
    if (card.counters?.castWindow !== undefined) {
        stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'castWindow', operation: 'set', value: -1 }));
    }
    // Generic graveyard recast (the `graveyardRecast` flag): spend
    // the recaster's once-per-turn latch (`activations_<method>`,
    // reset by the activations_ prefix at cleanup) and, if the flag
    // carries a rider (Serra's exile-and-gain), stamp it on the
    // recast permanent. The rider counter survives resolution onto
    // the battlefield — enterBattlefield resets only its whitelist,
    // not paragonRider.
    const recaster = quote.method ? availableGraveyardRecast(state, pid, quote.method) : null;
    if (recaster) {
        const gr = getCardBehavior(getMtgDsl(), recaster).graveyardRecast!;
        stampActions.push(modifyEntityCounter({ entityId: recaster.id, counterKey: `activations_${gr.method}`, operation: 'add', value: 1 }));
        if (gr.rider) stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'paragonRider', operation: 'set', value: pid }));
    }
    if (behavior.damageDivision && action.payload!.division) {
        stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'division', operation: 'set', value: JSON.stringify(action.payload!.division) }));
    }
    // Rebound (CR 702.87): a hand-cast rebound spell is marked at
    // CAST time; only actual RESOLUTION honors it (a countered or
    // fizzled rebound spell still goes to the graveyard).
    if (behavior.rebound && fromZone === 'hand') {
        stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'reboundOnResolve', operation: 'set', value: true }));
    }
    // Necromancy: "if you cast it any time a sorcery couldn't have
    // been cast [instant speed], sacrifice it at the next end step."
    // Stamp the cast-time speed at announce; the card's delayed
    // trigger reads castAtInstantSpeed on entry.
    if (behavior.sacIfInstantSpeed && sorcerySpeed(state, card, pid) !== true) {
        stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'castAtInstantSpeed', operation: 'set', value: true }));
    }
    // Zone provenance + destination override (flashback exiles on
    // ANY departure from the stack) — only for non-hand casts, so
    // ordinary casting's delta stream is unchanged.
    if (fromZone !== 'hand') {
        stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'fromZone', operation: 'set', value: fromZone }));
        // A face-down card (a foretold spell) turns FACE UP as it is
        // cast — the spell is public on the stack. Clear the override.
        if ((card as { visibility?: unknown }).visibility !== undefined) {
            stampActions.push(setEntityVisibility({ entityId: cardId, visibility: null }));
        }
        const dest = behavior.graveyardCasting?.method === quote.method && behavior.graveyardCasting.destination
            ? behavior.graveyardCasting.destination
            // Flashback exiles on any stack departure (CR 702.34a) — Lier's
            // blanket grant shares the granted-exile lane.
            : (quote.method === 'lier_flashback' ? 'exile'
            : (quote.method === 'granted' && card.counters?.grantedCastDestination === 'exile' ? 'exile' : undefined));
        if (dest) {
            stampActions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'stackDestination', operation: 'set', value: dest }));
        }
    }
    return stampActions;
}

/**
 * castTimeRiders — the flag-gated "when you cast this spell" riders, each
 * independently gated (inert and golden-neutral for every other card).
 * EMISSION ORDER IS GOLDEN-SENSITIVE: storm/replicate/copyOnSecondSpell copies
 * (+ their copy_retarget choices), then cascade, then Ugin's colored exile,
 * then Emrakul's extra turn.
 */
function castTimeRiders(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    pid: string,
    card: MtgCardInstance,
    cardId: string,
    behavior: MtgCardDef,
    action: GameAction,
    targets: string[],
): GameAction[] {
    // Storm (CR 702.40): one copy per spell cast before this one
    // this turn (all players — spells_cast_this_turn is exact
    // because casts are serial), minted ABOVE the original so
    // they resolve first; each poses a copy_retarget choice.
    const stormActions: GameAction[] = [];
    const copyCount = behavior.storm
        ? state.players.reduce((n, p) => n + (state.counters.spells_cast_this_turn[p] ?? 0), 0)
        : behavior.replicate ? ((action.payload!.x as number | undefined) ?? 0)
        : behavior.copyOnSecondSpell ? ((state.counters.spells_cast_this_turn[pid] ?? 0) >= 1 ? 1 : 0) : 0;
    if (copyCount > 0) {
        const { actions: copyActions, ids } = mintSpellCopiesOnStack(state, card, pid, copyCount, cardId, {
            counterOverrides: { controller: pid, targets: targets.join(',') },
        });
        stormActions.push(...copyActions);
        for (const [i, id] of ids.entries()) {
            stormActions.push(...postChoice(state, 'copy_retarget', pid, { copy: id }, `${cardId}_${i}`));
        }
    }
    // Cascade (CR 702.85): a cast-time rider, like storm — exile
    // from the top until a nonland card cheaper than this spell;
    // the shared 'cascade' choice offers the free cast and bottoms
    // the rest in random order. Deterministic reveal (deck order
    // is state), so the exile set is computed here.
    if (behavior.cascade) {
        const mv = manaValue(behavior);
        const deck = state.fields.deck[pid] || [];
        const exiled: string[] = [];
        let hit: string | null = null;
        for (const c of deck) {
            exiled.push(c.id);
            const b = getCardBehavior(getMtgDsl(), c);
            if (!b.types.includes('land') && manaValue(b) < mv) { hit = c.id; break; }
        }
        if (exiled.length > 0) {
            stormActions.push(revealEntity({ entityIds: exiled, toPlayers: 'all' }));
            for (const id of exiled) {
                stormActions.push(moveEntity({ entityId: id, toField: 'exile', toPlayerId: pid }));
            }
            stormActions.push(...postChoice(state, 'cascade', pid,
                { ids: exiled.join(','), ...(hit ? { hit } : {}) }, cardId));
        }
    }
    // Ugin, Eye of the Storms: "When you cast this spell, exile up
    // to one target permanent that's one or more colors." A cast-
    // time rider (gated on the def flag → inert for every other
    // card, golden-neutral), keyed to the spell on the stack as the
    // exile ability's source. The triggered ability goes on top of
    // the just-cast spell (resolves first).
    if (behavior.exileColoredOnCast) {
        stormActions.push(...postUginColoredExile(state, behavior.id, cardId, pid, `uginCast_${cardId}`));
    }
    // Emrakul, the Aeons Torn: "When you cast this spell, take an
    // extra turn after this one." A cast-time rider (gated on the
    // def flag → inert for every other card, golden-neutral) that
    // bumps the caster's extra_turns counter (the Time Walk shape).
    if (behavior.extraTurnOnCast) {
        stormActions.push(modifyCounter({ counterId: 'extra_turns', playerId: pid, operation: 'add', value: 1 }));
    }
    return stormActions;
}

export const mtgGameActions: MtgDsl['gameActions'] = {
        /**
         * EXCHANGE_PRIORITY — the shared priority pass, made stack-aware. This is
         * the heart of the stack-as-a-pattern: when every player passes in
         * succession and the stack is occupied, the TOP of the stack resolves
         * (LIFO) — passes reset and priority returns to the active player
         * (CR 117.3b/608). Only when every player passes over an EMPTY stack does
         * the pass count stand, letting `shouldAdvance` move the phase. Guard is
         * inherited from the shared pattern (must hold priority).
         */
        EXCHANGE_PRIORITY: {
            ...stackPriorityAction,
            enumerate: (_state, playerId) => [{ type: 'EXCHANGE_PRIORITY', playerId }],
        },

        /**
         * CAST_SPELL — announce a spell: pay its cost, choose (and validate)
         * targets, and put it ON THE STACK. It does not resolve here — resolution
         * happens via RESOLVE_TOP_OF_STACK once all players pass. The chosen
         * targets and the caster are persisted on the card instance itself
         * (MODIFY_ENTITY_COUNTER with string values), because the whole point of
         * the stack is that casting and resolving are separated by response
         * windows. The caster retains priority after casting (CR 601.2i).
         */
        CAST_SPELL: {
            id: 'CAST_SPELL',
            enumerate: (state, playerId) => {
                if (state.counters.priority !== playerId) return [];
                const castables = [
                    ...(state.fields.hand[playerId] || []),
                    // impulse permissions: exiled cards this player may play now —
                    // scanned across EVERY exile pile (batch 9 J: Ragavan's loot
                    // sits in the VICTIM'S pile, playable by the controller).
                    ...state.players.flatMap(p => (state.fields.exile[p] || [])
                        .filter(c => impulsePlayableCard(state, playerId, c.id) !== undefined)),
                ];
                const out: GameAction[] = [];
                for (const card of castables) {
                    for (const payload of enumCastShapes(state, playerId, card)) {
                        out.push({ type: 'CAST_SPELL', playerId, payload });
                    }
                }
                // Graveyard casts (flashback/escape, Lurrus 'dreamden', Serra
                // 'paragon', Snapcaster grants, Yawgmoth's Will) are enumerated
                // separately: each yard card is offered under every method its
                // graveyard ladder currently accepts. Mirrors the PLAY_LAND
                // enumerator, which already scans the graveyard for land plays.
                for (const card of state.fields.graveyard[playerId] || []) {
                    for (const forced of graveyardCastMethods(state, playerId, card)) {
                        for (const payload of enumGraveyardCastShapes(state, playerId, card, forced)) {
                            out.push({ type: 'CAST_SPELL', playerId, payload });
                        }
                    }
                }
                return out;
            },
            guard: (state, action) => {
                // A WINDOW CAST (payload.window) happens as a choice resolves
                // — inside the freeze, without priority, ignoring timing
                // (madness CR 702.35a; Chandra's "you may cast that card").
                // Its legitimacy is the one-shot castWindow stamp, checked
                // below once the card is located; everything else (zone
                // legality, prohibitions, costs, targets) applies unchanged.
                const windowCast = action.payload?.window === true;
                if (!windowCast) {
                    const halted = haltedError(state);
                    if (halted) return halted;
                }
                const pid = action.playerId ?? '';
                if (!windowCast && pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                const cardId = action.payload?.cardId;
                if (typeof cardId !== 'string') return 'Invalid payload. Must contain cardId (string).';
                const located = locateCastableCard(state, pid, cardId, action.payload?.method as string | undefined);
                if (typeof located === 'string') return located;
                const card = located;
                if (windowCast && card.counters?.castWindow !== state.turnState.turnNumber) {
                    return `'${card.name}' has no live cast window.`;
                }

                const behavior = getCardBehavior(getMtgDsl(), card);
                // Timing/speed is the cardType's business (sorcery vs instant vs
                // flash override) — delegate to its validateCast gatekeeper. No
                // gatekeeper at all means the card is never cast (lands).
                if (!behavior.validateCast) {
                    return `'${card.name}' is not a castable spell. (Lands are played with PLAY_LAND.)`;
                }
                // A live MADNESS window ignores timing (CR 702.35a: the cast
                // happens as the window resolves, whatever the card's speed).
                const madnessWindow = (action.payload?.method === 'madness')
                    && grantedCastActive(state, card)
                    && card.counters?.grantedCastMethod === 'madness';
                // Teferi +1: a player-anchored permission lets SORCERIES be
                // cast as though they had flash.
                const flashSorceries = behavior.types.includes('sorcery')
                    && (state.effects ?? []).some(e =>
                        e.kind === 'permission' && e.key === 'sorceries_flash' && e.targetId === pid);
                if (!madnessWindow && !flashSorceries && !windowCast) {
                    const timing = behavior.validateCast(state, card, pid);
                    if (timing !== true) return timing;
                }
                // Rule-changing statics on permanents (Teferi Time Raveler,
                // Jennifer Walters): any battlefield permanent's prohibitCast
                // hook may veto this announcement.
                const prohibited = castProhibitionError(state, pid, card);
                if (prohibited) return prohibited;

                // Optional-cost shape — GENERIC enforcement driven by the same
                // declarative `optionalCosts` data a client renders its cast
                // dialog from (one source of truth; a missing required
                // decision is rejected here, before any card hook runs).
                const options = (action.payload?.options ?? []) as unknown;
                if (!Array.isArray(options) || options.some(o => typeof o !== 'string')) {
                    return 'options must be string[] (chosen optional-cost keys).';
                }
                const optSpec = behavior.optionalCosts;
                if (!optSpec && options.length > 0) return `'${card.name}' has no optional costs.`;
                const optionTargets = (action.payload?.optionTargets ?? {}) as Record<string, unknown>;
                if (optSpec) {
                    for (const key of options as string[]) {
                        if (!optSpec.options[key]) return `'${card.name}' has no option '${key}'.`;
                    }
                    if (new Set(options).size !== options.length) return 'Duplicate options.';
                    if (options.length < (optSpec.min ?? 0)) {
                        return `'${card.name}' requires at least ${optSpec.min} chosen option(s).`;
                    }
                    if (optSpec.max !== undefined && options.length > optSpec.max) {
                        return `'${card.name}' allows at most ${optSpec.max} chosen option(s).`;
                    }
                    const flatTargets = (action.payload?.targets as string[] | undefined) ?? [];
                    for (const key of options as string[]) {
                        const tspec = optSpec.options[key]!.targets;
                        if (!tspec) continue;
                        const ts = optionTargets[key];
                        if (!Array.isArray(ts) || ts.some(t => typeof t !== 'string')
                            || ts.length < tspec.min || ts.length > tspec.max) {
                            return `Option '${key}' of '${card.name}' requires ${tspec.min === tspec.max ? tspec.min : `${tspec.min}-${tspec.max}`} target(s).`;
                        }
                        // The modal convention's load-bearing invariant: every
                        // mode target must ALSO appear in the flat `targets`,
                        // because the flat list is what per-card validation and
                        // the resolution-time fizzle rule read. Without this, a
                        // smuggled optionTargets id bypasses both.
                        for (const t of ts as string[]) {
                            if (!flatTargets.includes(t)) {
                                return `Option '${key}' target '${t}' must also appear in the spell's targets.`;
                            }
                        }
                    }
                    if (behavior.validateOptions) {
                        const r = behavior.validateOptions(state, card, pid, options as string[], optionTargets as Record<string, string[]>);
                        if (r !== true) return r;
                    }
                }

                // Repeated modal ("Choose N, same mode allowed" — the Confluences):
                // an index-parallel { modes, modeTargets }. Each targeted mode's id
                // must also live in the flat `targets` (so protection/ward/fizzle
                // see it); per-selection legality is the card's validateModal.
                if (behavior.modal) {
                    const modes = action.payload?.modes;
                    if (!Array.isArray(modes) || modes.some(m => typeof m !== 'string')) {
                        return `'${card.name}' requires modes: string[] (choose ${behavior.modal.count}).`;
                    }
                    if (modes.length !== behavior.modal.count) {
                        return `'${card.name}' must choose exactly ${behavior.modal.count} mode(s) (chose ${modes.length}).`;
                    }
                    const modeTargets = (action.payload?.modeTargets ?? modes.map(() => null)) as unknown;
                    if (!Array.isArray(modeTargets) || modeTargets.length !== modes.length
                        || modeTargets.some(t => t !== null && typeof t !== 'string')) {
                        return `'${card.name}' modeTargets must be a (string|null)[] parallel to modes.`;
                    }
                    const flat = (action.payload?.targets as string[] | undefined) ?? [];
                    const seenTargets: string[] = [];
                    for (let i = 0; i < modes.length; i++) {
                        const spec = behavior.modal.options[modes[i] as string];
                        if (!spec) return `'${card.name}' has no mode '${modes[i]}'.`;
                        const t = (modeTargets as (string | null)[])[i];
                        if (spec.targeted) {
                            if (typeof t !== 'string') return `Mode '${modes[i]}' of '${card.name}' requires a target.`;
                            if (!flat.includes(t)) return `Mode target '${t}' must also appear in the spell's targets.`;
                            // CR 601.2c: distinct "target" per selection instance.
                            if (seenTargets.includes(t)) return `'${t}' can't be chosen for more than one mode.`;
                            seenTargets.push(t);
                        } else if (t !== null) {
                            return `Mode '${modes[i]}' of '${card.name}' takes no target.`;
                        }
                    }
                    if (behavior.validateModal) {
                        const r = behavior.validateModal(state, card, pid, modes as string[], modeTargets as (string | null)[]);
                        if (r !== true) return r;
                    }
                }

                // Announcement cost: ONE authority (computeCastCost) covers the
                // chosen METHOD (printed or an alternateCosts entry, its
                // availability included), chosen optional costs, X/phyrexian
                // resolution, and reductions. Non-mana components validate
                // through MTG_PAYMENT_KINDS against payload.payment BEFORE
                // anything is paid (the GA Floating-Memory ordering).
                const payment = (action.payload?.payment ?? {}) as Record<string, unknown>;
                if (typeof payment !== 'object' || payment === null || Array.isArray(payment)) {
                    return 'payment must be an object.';
                }
                const quote = computeCastCost(state, card, pid, {
                    method: action.payload?.method as string | undefined,
                    options: options as string[],
                    x: action.payload?.x as number | undefined,
                    payment: payment as { phyrexianLife?: number },
                });
                if (typeof quote === 'string') return quote;
                for (const comp of quote.components) {
                    const kind = MTG_PAYMENT_KINDS[comp.kind];
                    if (!kind) return `Unknown payment kind '${comp.kind}'.`;
                    const r = kind.validate(state, pid, comp.params, payment[comp.kind], { castingCardId: cardId });
                    if (r !== true) return r;
                }
                // Hygiene: every payment key must belong to this announcement.
                for (const key of Object.keys(payment)) {
                    if (key !== 'phyrexianLife' && !quote.components.some(c => c.kind === key)) {
                        return `payment.${key} does not apply to this cast.`;
                    }
                }
                // "You can't spend mana to cast this spell" (Hogaak): convoke +
                // delve must reduce the announced cost to {0}. Any residual would
                // require mana, which is forbidden — reject the announcement.
                if (behavior.cantSpendMana && quote.mana !== '') {
                    return `'${card.name}' can't be cast by spending mana — convoke and delve must cover the whole cost (remaining: {${quote.mana}}).`;
                }
                // CR 601.2g-h: mana abilities are activated DURING payment —
                // no pre-floated mana required. Payable = a plan exists over
                // the floating pools + untapped sources (execute emits its taps).
                // Black Widow's impulse grant: "mana of any type can be spent
                // to cast that spell" — rewrite colored pips to generic so any
                // color pays (mirrors the ACTIVATE_ABILITY any-color path).
                const castMana = card.counters?.castAnyColor ? spendAsAnyColor(quote.mana) : quote.mana;
                // Manual payment (batch 6 C, full-control cast): a client that
                // wants "never auto-tap for me" stamps `poolsOnly` on the cast —
                // the plan may then use only the floating pools, so the guard's
                // verdict doubles as the client's disabled-CAST signal.
                const poolsOnly = action.payload?.poolsOnly === true;
                if (planManaPayment(state, pid, castMana, {
                    forSpell: true, poolsOnly,
                    forCreatureSpell: behavior.types.includes('creature'),
                    forArtifactSpell: behavior.types.includes('artifact'),
                    forLegendarySpell: behavior.supertypes?.includes('Legendary') === true,
                    forSubtypes: behavior.subtypes ?? [],
                }) === null) {
                    return poolsOnly
                        ? `Cannot pay '${card.name}' cost '${castMana}' from floating mana alone — float the mana first (manual payment).`
                        : `Cannot pay '${card.name}' cost '${castMana}' — not enough mana (floating + untapped sources).`;
                }

                if (behavior.validateTargets) {
                    // Absent targets = an untargeted announcement ([]) — the
                    // method-aware validator decides if that's legal (an
                    // overloaded Damn targets nothing; a normal one must).
                    const targets = action.payload?.targets ?? [];
                    if (!Array.isArray(targets) || targets.some(t => typeof t !== 'string')) {
                        return `'${card.name}' targets must be string[].`;
                    }
                    // Declared arity is enforced HERE, centrally (CR 601.2c) —
                    // card validators stay per-target so the independent
                    // resolution re-check (which calls them with singletons,
                    // CR 608.2b) never trips a count rule (Hidden Strings'
                    // two required targets).
                    if (behavior.targetArity) {
                        const { min, max } = behavior.targetArity;
                        if (min !== undefined && targets.length < min) {
                            return `'${card.name}' requires at least ${min} target(s).`;
                        }
                        if (typeof max === 'number' && targets.length > max) {
                            return `'${card.name}' takes at most ${max} target(s).`;
                        }
                    }
                    const result = behavior.validateTargets(state, targets as string[], pid, { id: card.id, ...(typeof action.payload?.method === 'string' ? { method: action.payload.method as string } : {}) });
                    if (result !== true) return result;
                    const restricted = targetingRestrictionError(state, targets as string[], pid, cardColors(behavior), behavior.types);
                    if (restricted) return restricted;
                }
                // "N damage divided as you choose": the division is announced
                // (CR 601.2b) — payload.division maps each target to ≥1, sums
                // to the total, and covers exactly the flat targets.
                if (behavior.damageDivision) {
                    const targets = (action.payload?.targets ?? []) as string[];
                    const div = action.payload?.division as Record<string, unknown> | undefined;
                    if (typeof div !== 'object' || div === null || Array.isArray(div)) {
                        return `'${card.name}' requires payload.division ({targetId: amount}).`;
                    }
                    const keys = Object.keys(div);
                    if (keys.length !== targets.length || keys.some(k => !targets.includes(k))) {
                        return 'division keys must be exactly the announced targets.';
                    }
                    let sum = 0;
                    for (const k of keys) {
                        const v = div[k];
                        if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return 'each division amount must be an integer ≥ 1.';
                        sum += v;
                    }
                    if (sum !== behavior.damageDivision.total) {
                        return `division must sum to ${behavior.damageDivision.total} (got ${sum}).`;
                    }
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const card = locateCastableCard(state, pid, cardId, action.payload!.method as string | undefined) as MtgCardInstance;
                const fromZone = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cardId)!.fieldName;
                const behavior = getCardBehavior(getMtgDsl(), card);
                const options = (action.payload!.options as string[] | undefined) ?? [];
                const payment = (action.payload!.payment ?? {}) as Record<string, unknown>;
                const targets = (action.payload!.targets as string[] | undefined) ?? [];
                // Guard proved the announcement legal; recompute the same quote
                // (pure inputs → same answer) — it drives both the payment and
                // the method/graveyard-recast stamps.
                const quote = computeCastCost(state, card, pid, {
                    method: action.payload!.method as string | undefined,
                    options,
                    x: action.payload!.x as number | undefined,
                    payment: payment as { phyrexianLife?: number },
                }) as CastCostQuote;

                // Three seams (defined above): pay the cost + settle pools; stamp
                // the persisted cast-time choices; run the flag-gated riders.
                const { payActions, tapActions, poolActions } = payAndTap(state, pid, card, behavior, quote, payment, cardId, action.payload?.poolsOnly === true);
                const stampActions = castStampActions(state, pid, card, cardId, behavior, action, quote, fromZone, options);
                const riderActions = castTimeRiders(state, pid, card, cardId, behavior, action, targets);

                return [
                    ...stampActions,
                    ...payActions,
                    ...tapActions,
                    // Casting is an action: every player gets to respond anew.
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                    modifyCounter({ counterId: 'spells_cast_this_turn', playerId: pid, operation: 'add', value: 1 }),
                    // Ordinal for "second creature spell this turn" watchers
                    // (Vengevine) — emitted only for creature spells.
                    ...(behavior.types.includes('creature')
                        ? [modifyCounter({ counterId: 'creature_spells_cast_this_turn', playerId: pid, operation: 'add', value: 1 })]
                        : []),
                    modifyCounter({ counterId: 'spells_cast_this_game', playerId: pid, operation: 'add', value: 1 }),
                    // Pool settle + payment-derived stamps (floating pools,
                    // cantBeCountered/gainsHaste, Converge colorsSpent).
                    ...poolActions,
                    modifyEntityCounter({ entityId: cardId, counterKey: 'controller', operation: 'set', value: pid }),
                    modifyEntityCounter({ entityId: cardId, counterKey: 'targets', operation: 'set', value: targets.join(',') }),
                    moveEntity({ entityId: cardId, toField: 'stack' }),
                    ...riderActions,
                    // Ward challenges: each warded opposing target ransoms
                    // this spell (pay, or it's countered).
                    ...wardChallenges(state, pid, targets, cardId, 'spell'),
                    // The semantic "a spell was cast" event (CR 601) — emitted
                    // last, with the spell already on the stack, so "whenever
                    // you cast a spell" watchers (prowess, artifact-cast) read
                    // it off the stack. See the SPELL_CAST def.
                    { type: 'SPELL_CAST', playerId: pid, payload: { playerId: pid, cardId, targets } },
                ];
            },
        },

        /**
         * RESOLVE_TOP_OF_STACK — pop the top stack object (LIFO) and resolve it:
         * re-validate its persisted targets (all-illegal → the spell FIZZLES to
         * the graveyard with no effect, CR 608.2b), otherwise run its
         * resolveEffect with those targets, then put it in its controller's
         * graveyard. Internal-only: enqueued by EXCHANGE_PRIORITY's all-pass
         * branch, never dispatched by a player.
         */
        RESOLVE_TOP_OF_STACK: {
            id: 'RESOLVE_TOP_OF_STACK',
            guard: internalOnly,
            execute: (state, _action) => {
                const stack = state.fields.stack;
                const top = stack[stack.length - 1];
                if (!top) return [];

                const controller = top.counters?.controller ?? state.turnState.activePlayerId!;
                const behavior = getCardBehavior(getMtgDsl(), top);
                const targets = (top.counters?.targets ?? '').split(',').filter(t => t.length > 0);
                const self = { id: top.id, ...(top.counters?.source !== undefined ? { sourceId: top.counters.source as string } : {}), ...(top.counters?.method !== undefined ? { method: top.counters.method as string } : {}) };

                // CR 608.2b/c target legality at resolution. Default = all-or-nothing
                // (single-target spells + relational/paired ones): the whole target
                // list is re-checked and any illegal target fizzles the spell.
                // `independentTargets` spells ("up to two ~", divided damage) judge
                // each target on its OWN — the spell fizzles only if EVERY target is
                // illegal, else it resolves affecting just the survivors.
                let effectTargets = targets;
                let targetsIllegal: boolean;
                if (behavior.independentTargets && behavior.validateTargets !== undefined && targets.length > 0) {
                    const legal = targets.filter(t =>
                        behavior.validateTargets!(state, [t], controller, self) === true
                        && targetingRestrictionError(state, [t], controller) === null);
                    targetsIllegal = legal.length === 0; // all targets illegal → fizzle
                    effectTargets = legal;
                } else {
                    targetsIllegal =
                        (behavior.validateTargets !== undefined && behavior.validateTargets(state, targets, controller, self) !== true)
                        || (targets.length > 0 && targetingRestrictionError(state, targets, controller) !== null);
                }
                // A flashback spell leaves the stack to EXILE however it goes
                // (resolution, fizzle, countered) — CR 702.34a.
                const terminalZone = (top.counters?.stackDestination as (keyof MtgFields & string) | undefined) ?? 'graveyard';
                if (targetsIllegal) {
                    // Fizzle: no effect. Spells go to the graveyard (or their
                    // destination override); abilities (resolveFizzle) cease to
                    // exist. STACK_FIZZLED is the semantic marker (client logs
                    // render it — a silent fizzle reads as "nothing happened":
                    // dogfood batch 10, Bristly Bill + own Lightning Greaves).
                    const reason = (targets.length > 0 && targetingRestrictionError(state, targets, controller))
                        || 'its targets are no longer legal';
                    return [
                        { type: 'STACK_FIZZLED', payload: { entityId: top.id, templateId: top.entityId, name: behavior.name ?? top.entityId, controllerId: controller, targets, reason } } as GameAction,
                        ...(behavior.resolveFizzle
                            ? behavior.resolveFizzle(state, top, controller, targets)
                            : [moveEntity({ entityId: top.id, toField: terminalZone, toPlayerId: controller })]),
                    ];
                }

                // Effect, then the terminal step: a permanent spell becomes a
                // permanent (its cardType's resolveSpell → battlefield); anything
                // else finishes in its controller's graveyard (CR 608.3a/608.2m).
                // Rebound: RESOLUTION (and only resolution) sends the spell
                // to exile — the fizzle/counter paths above keep 'graveyard'.
                // The stamp is ONE-SHOT: the free recast from exile resolves
                // to the graveyard like any other spell.
                const resolvedZone = top.counters?.reboundOnResolve === true ? 'exile' : terminalZone;
                return [
                    ...(top.counters?.reboundOnResolve === true
                        ? [modifyEntityCounter({ entityId: top.id, counterKey: 'reboundOnResolve', operation: 'set', value: false })]
                        : []),
                    ...(behavior.resolveEffect?.(state, top, controller, effectTargets) ?? []),
                    ...(behavior.resolveSpell
                        ? behavior.resolveSpell(state, top, controller, effectTargets)
                        : [moveEntity({ entityId: top.id, toField: resolvedZone, toPlayerId: controller })]),
                ];
            },
        },

        /**
         * SPELL_COUNTERED — the semantic "a spell was countered" event: moves the
         * targeted stack object to its controller's graveyard WITHOUT resolving
         * it. A distinct action (rather than a bare MOVE_ENTITY inside the
         * counterspell's effect) so the delta reads "countered", a client can
         * animate it differently from a resolution, and future "whenever a spell
         * is countered" triggers have their executed event to observe. Fizzles
         * silently if the target already left the stack. Internal-only.
         */
        SPELL_COUNTERED: {
            id: 'SPELL_COUNTERED',
            guard: internalOnly,
            execute: (state, action) => {
                const targetId = action.payload!.targetId as string;
                const target = state.fields.stack.find(c => c.id === targetId);
                if (!target) return []; // already resolved/countered — nothing to counter
                const controller = target.counters?.controller ?? state.turnState.activePlayerId!;
                // Default: owner-side graveyard. 'exile' override for "if that
                // spell is countered this way, exile it instead" (Force of
                // Negation) — a destination the COUNTERING effect chooses.
                const toZone = (action.payload!.toZone as (keyof MtgFields & string) | undefined)
                    ?? (target.counters?.stackDestination as (keyof MtgFields & string) | undefined)
                    ?? 'graveyard';
                const toIndex = action.payload!.toIndex as number | undefined;
                return [moveEntity({ entityId: targetId, toField: toZone, toPlayerId: controller, ...(toIndex !== undefined ? { index: toIndex } : {}) })];
            },
        },

        /**
         * DECLARE_ATTACKERS — INTERNAL event (CR 508: a turn-based action, NOT a
         * priority action). Emitted by the `declare_attackers` pending choice's
         * resolveChoice (posted in combat_attackers.onEnter, chooser = active
         * player) once the attacker set is validated. Marks the attackers
         * (attacking / attackedOnTurn / attackTarget), taps non-vigilance
         * creatures, and — as the semantic "a creature attacks" event — is what
         * every "whenever ~ attacks" trigger observes. Validation + enumeration
         * live on the choice (cards.ts `declare_attackers`).
         */
        DECLARE_ATTACKERS: {
            id: 'DECLARE_ATTACKERS',
            guard: internalOnly,
            execute: (state, action) => {
                const ids = action.payload!.attackerIds as string[];
                const actions: GameAction[] = [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                    modifyCounter({ counterId: 'creatures_attacked_this_turn', operation: 'add', value: ids.length }),
                    modifyCounter({ counterId: 'creatures_attacked_this_combat', operation: 'add', value: ids.length }),
                ];
                // Per-creature attack provenance (Lightshield Array) — GATED on a
                // tracksAttackers static so it is inert (golden-neutral) otherwise.
                if (state.players.some(pp => (state.fields.battlefield[pp] || []).some(c =>
                    c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).tracksAttackers === true))) {
                    for (const id of ids) {
                        actions.push(modifyEntityCounter({ entityId: id, counterKey: 'attackedThisTurn', operation: 'set', value: true }));
                    }
                }
                const attackTargets = (action.payload?.attackTargets ?? {}) as Record<string, string>;
                const board = state.fields.battlefield[action.playerId!] || [];
                for (const id of ids) {
                    actions.push(modifyEntityCounter({ entityId: id, counterKey: 'attacking', operation: 'set', value: true }));
                    // "Attacked this turn" provenance (boast, raid): survives
                    // the combat-end 'attacking' sweep, compared to turnNumber.
                    actions.push(modifyEntityCounter({ entityId: id, counterKey: 'attackedOnTurn', operation: 'set', value: state.turnState.turnNumber }));
                    // Vigilance: attacking doesn't tap (CR 702.20).
                    const attacker = board.find(c => c.id === id);
                    if (!attacker || !hasKeyword(state, attacker, 'vigilance')) {
                        actions.push(modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true }));
                    }
                    actions.push(modifyEntityCounter({ entityId: id, counterKey: 'attackTarget', operation: 'set', value: attackTargets[id] ?? '' }));
                }
                return actions;
            },
        },

        /**
         * DECLARE_BLOCKERS — INTERNAL event (CR 509: a turn-based action, NOT a
         * priority action). Emitted by the `declare_blockers` pending choice's
         * resolveChoice (posted in combat_blockers.onEnter, chooser = defending
         * player). Marks each blocker (`blocking` = its attacker) and each
         * blocked attacker (`blocked`, sticky per CR 510.1c). Priority is already
         * the active player's (set by combat_blockers.onEnter) — no reset needed,
         * so the attacker correctly gets the first post-blocks window (CR 509.4a)
         * with no defender-priority hack. Validation + enumeration live on the
         * choice (cards.ts `declare_blockers`).
         */
        DECLARE_BLOCKERS: {
            id: 'DECLARE_BLOCKERS',
            guard: internalOnly,
            execute: (state, action) => {
                const blocks = action.payload!.blocks as { blockerId: string; attackerId: string }[];
                const actions: GameAction[] = [];
                for (const { blockerId, attackerId } of blocks) {
                    actions.push(modifyEntityCounter({ entityId: blockerId, counterKey: 'blocking', operation: 'set', value: attackerId }));
                    // The attacker itself becomes BLOCKED — a sticky mark that
                    // survives its blockers (CR 510.1c: killing the blocker
                    // does not let the attacker through).
                    actions.push(modifyEntityCounter({ entityId: attackerId, counterKey: 'blocked', operation: 'set', value: true }));
                }
                return actions;
            },
        },

        /**
         * NINJUTSU (CR 702.49) — an activated ability that works from HAND, so it
         * gets its own action (ACTIVATE_ABILITY is battlefield-gated). Window: the
         * declare-blockers step, AFTER blockers are declared (the choice resolved,
         * no pending choice, empty stack) while the active player holds priority.
         * Cost: `ninjutsu.cost` mana + return an UNBLOCKED attacker you control to
         * hand. Effect: put the ninja onto the battlefield from hand tapped and
         * attacking, inheriting the returned attacker's target — so it deals its
         * combat damage this same combat (the muster re-stamp pattern: enterBattle-
         * field resets attacking/tapped, then we set them, latest write wins).
         */
        NINJUTSU: {
            id: 'NINJUTSU',
            enumerate: (state, playerId) => {
                if (state.turnState.phaseId !== 'combat_blockers') return [];
                if (state.turnState.activePlayerId !== playerId || state.counters.priority !== playerId) return [];
                if (pendingChoice(state) !== null || state.fields.stack.length !== 0) return [];
                const unblocked = (state.fields.battlefield[playerId] || [])
                    .filter(c => c.counters?.attacking && !c.counters?.blocked);
                if (unblocked.length === 0) return [];
                const out: GameAction[] = [];
                for (const card of state.fields.hand[playerId] || []) {
                    const nj = getCardBehavior(getMtgDsl(), card).ninjutsu;
                    if (!nj) continue;
                    if (planManaPayment(state, playerId, nj.cost, {}) === null) continue;
                    for (const atk of unblocked) {
                        out.push({ type: 'NINJUTSU', playerId, payload: { cardId: card.id, returnId: atk.id } });
                    }
                }
                return out;
            },
            guard: (state, action) => {
                const over = gameOverError(state);
                if (over) return over;
                const pid = action.playerId ?? '';
                if (state.turnState.phaseId !== 'combat_blockers') {
                    return 'Ninjutsu works only during the declare-blockers step, after blockers are declared.';
                }
                if (pendingChoice(state) !== null) return 'Ninjutsu must wait until blockers are declared.';
                if (state.fields.stack.length !== 0) return 'Ninjutsu can only be activated with an empty stack.';
                if (state.turnState.activePlayerId !== pid || state.counters.priority !== pid) {
                    return `Player '${pid}' can't use ninjutsu now (not their priority in their own combat).`;
                }
                const cardId = action.payload?.cardId;
                const returnId = action.payload?.returnId;
                if (typeof cardId !== 'string' || typeof returnId !== 'string') {
                    return 'Ninjutsu payload needs { cardId, returnId }.';
                }
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId);
                if (!card) return `'${cardId}' is not in your hand.`;
                const nj = getCardBehavior(getMtgDsl(), card).ninjutsu;
                if (!nj) return `'${card.name}' has no ninjutsu.`;
                const attacker = (state.fields.battlefield[pid] || []).find(c => c.id === returnId);
                if (!attacker) return `'${returnId}' is not a permanent you control.`;
                if (!attacker.counters?.attacking || attacker.counters?.blocked) {
                    return `'${attacker.name}' is not an unblocked attacker.`;
                }
                if (planManaPayment(state, pid, nj.cost, {}) === null) {
                    return `Cannot pay ninjutsu cost '{${nj.cost}}' (floating + untapped sources).`;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const returnId = action.payload!.returnId as string;
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId)!;
                const nj = getCardBehavior(getMtgDsl(), card).ninjutsu!;
                const attacker = (state.fields.battlefield[pid] || []).find(c => c.id === returnId)!;
                // Inherit the returned attacker's target (a planeswalker id, or ''
                // for the defending player) so the ninja attacks the same thing.
                const inheritedTarget = (attacker.counters?.attackTarget as string | undefined) ?? '';
                return [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                    ...planAndPay(state, pid, nj.cost)!,
                    // Return the unblocked attacker to hand (it leaves combat).
                    moveEntity({ entityId: returnId, toField: 'hand', toPlayerId: (attacker.owner as string | undefined) ?? pid }),
                    // Put the ninja onto the battlefield, then re-stamp it as a
                    // tapped, unblocked attacker (enterBattlefield reset it first).
                    ...enterBattlefield(state, card, pid),
                    modifyEntityCounter({ entityId: cardId, counterKey: 'tapped', operation: 'set', value: true }),
                    modifyEntityCounter({ entityId: cardId, counterKey: 'attacking', operation: 'set', value: true }),
                    modifyEntityCounter({ entityId: cardId, counterKey: 'attackedOnTurn', operation: 'set', value: state.turnState.turnNumber }),
                    modifyEntityCounter({ entityId: cardId, counterKey: 'attackTarget', operation: 'set', value: inheritedTarget }),
                ];
            },
        },

        /**
         * PLAY_LAND — a *special action*, not a spell: it never uses the stack and
         * can't be responded to (CR 116.2a). Legal only while its controller holds
         * priority, during a main phase of their own turn, with an empty stack, and
         * at most once per turn.
         */
        PLAY_LAND: {
            id: 'PLAY_LAND',
            enumerate: (state, playerId) => {
                const out: GameAction[] = [];
                for (const c of state.fields.hand[playerId] || []) {
                    const behavior = getCardBehavior(getMtgDsl(), c);
                    if (behavior.types.includes('land')) {
                        out.push({ type: 'PLAY_LAND', playerId, payload: { cardId: c.id } });
                    }
                    // MDFC land back (spell//land cards): offer the back face too.
                    const back = behavior.backFace ? getBehaviorByTemplateId(getMtgDsl(), behavior.backFace) : undefined;
                    if (back?.types.includes('land')) {
                        out.push({ type: 'PLAY_LAND', playerId, payload: { cardId: c.id, face: 'back' } });
                    }
                }
                // Lands under an impulse permission ("you may play that card"):
                // an exiled land the guard already accepts (Ragavan/Robber can
                // exile an opponent's land into MY exile). Mirrors CAST_SPELL's
                // exile scan so the client is offered the play.
                for (const c of state.fields.exile[playerId] || []) {
                    if (impulsePlayableCard(state, playerId, c.id) && getCardBehavior(getMtgDsl(), c).types.includes('land')) {
                        out.push({ type: 'PLAY_LAND', playerId, payload: { cardId: c.id } });
                    }
                }
                // Lands playable from the graveyard (Icetill Explorer, Mole Man,
                // or Yawgmoth's Will's blanket grant).
                if (graveyardCastPermission(state, playerId) || canPlayLandsFromGraveyard(state, playerId)) {
                    for (const c of state.fields.graveyard[playerId] || []) {
                        if (getCardBehavior(getMtgDsl(), c).types.includes('land')) {
                            out.push({ type: 'PLAY_LAND', playerId, payload: { cardId: c.id } });
                        }
                    }
                } else if (availableGraveyardLandRecaster(state, playerId)) {
                    // graveyardRecast + playLand (Serra Paragon): the once-per-turn
                    // land play (only when no blanket grant already covers it, so the
                    // shared latch isn't spent needlessly). viaParagon signals the
                    // execute to spend the latch + stamp the rider.
                    for (const c of state.fields.graveyard[playerId] || []) {
                        if (getCardBehavior(getMtgDsl(), c).types.includes('land')) {
                            out.push({ type: 'PLAY_LAND', playerId, payload: { cardId: c.id, viaParagon: true } });
                        }
                    }
                }
                return out;
            },
            guard: (state, action) => {
                const halted = haltedError(state);
                if (halted) return halted;
                const pid = action.playerId ?? '';
                if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                if (pid !== state.turnState.activePlayerId) {
                    return 'A land can only be played during your own turn.';
                }
                if (state.turnState.phaseId !== 'main1' && state.turnState.phaseId !== 'main2') {
                    return `A land can only be played during a main phase (current: '${state.turnState.phaseId}').`;
                }
                if (state.fields.stack.length > 0) {
                    return 'A land can only be played while the stack is empty.';
                }
                if ((state.counters.lands_played_this_turn[pid] ?? 0) >= landDropAllowance(state, pid)) {
                    return 'You have already played the maximum number of lands this turn.';
                }
                const cardId = action.payload?.cardId;
                if (typeof cardId !== 'string') return 'Invalid payload. Must contain cardId (string).';
                const topPlayable = (state.fields.deck[pid] || [])[0]?.id === cardId
                    && controlsLibraryTopCaster(state, pid)
                    ? (state.fields.deck[pid] || [])[0] : undefined;
                // Graveyard play: Yawgmoth's Will grants ANY card; a
                // playLandsFromGraveyard permanent (Icetill/Mole Man) grants
                // only lands (checked below by the ordinary land-type guard).
                const fromGraveyard = (graveyardCastPermission(state, pid) || canPlayLandsFromGraveyard(state, pid) || availableGraveyardLandRecaster(state, pid))
                    ? (state.fields.graveyard[pid] || []).find(c => c.id === cardId) : undefined;
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId)
                    ?? impulsePlayableCard(state, pid, cardId)
                    ?? topPlayable
                    ?? fromGraveyard;
                if (!card) return `Card '${cardId}' is not in player '${pid}' hand (or playable from exile/graveyard/library top).`;
                const behavior = getCardBehavior(getMtgDsl(), card);
                if (action.payload?.face === 'back') {
                    const back = behavior.backFace ? getBehaviorByTemplateId(getMtgDsl(), behavior.backFace) : undefined;
                    if (!back || !back.types.includes('land')) return `'${card.name}' has no land back face.`;
                    return true;
                }
                if (!behavior.types.includes('land')) {
                    return `'${card.name}' is not a land. Use CAST_SPELL for spells.`;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const card = ((state.fields.hand[pid] || []).find(c => c.id === cardId)
                    ?? ((state.fields.deck[pid] || [])[0]?.id === cardId ? (state.fields.deck[pid] || [])[0] : undefined)
                    ?? impulsePlayableCard(state, pid, cardId)
                    ?? (state.fields.graveyard[pid] || []).find(c => c.id === cardId))!;
                const behavior = getCardBehavior(getMtgDsl(), card);
                const asBack = action.payload?.face === 'back' && behavior.backFace !== undefined;
                // The recaster granting this graveyard land play (Serra Paragon):
                // spend its shared latch, and grant the rider directly if the flag
                // carries one (the land enters HERE, not via a stack resolution).
                const landRecaster = action.payload?.viaParagon === true ? availableGraveyardLandRecaster(state, pid) : null;
                const recastLandActions: GameAction[] = landRecaster ? (() => {
                    const gr = getCardBehavior(getMtgDsl(), landRecaster).graveyardRecast!;
                    return [
                        modifyEntityCounter({ entityId: landRecaster.id, counterKey: `activations_${gr.method}`, operation: 'add', value: 1 }),
                        ...(gr.rider ? exileOnDeathEffect(state, { instanceId: card.id, templateId: card.entityId }, card.id, { player: pid, amount: 2 }) : []),
                    ];
                })() : [];
                return [
                    // Taking a special action resets the consecutive-pass count —
                    // every player gets a fresh chance to respond/act (CR 116.4).
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                    modifyCounter({ counterId: 'lands_played_this_turn', playerId: pid, operation: 'add', value: 1 }),
                    // MDFC land back: transform in hand, then enter as that face.
                    ...(asBack ? transformTo(state, card.id, behavior.backFace!) : []),
                    // Entry through the chokepoint: entersTapped def data and
                    // printed abilities apply to played lands like any other
                    // permanent.
                    ...enterBattlefield(state, asBack ? { id: card.id, entityId: behavior.backFace! } : card, pid),
                    // graveyardRecast + playLand (Serra Paragon): the once-per-turn
                    // land play spends the shared latch and, if the flag carries a
                    // rider, stamps the exile-and-gain rider on the land (granted
                    // AFTER entry so it survives enterBattlefield's reset whitelist).
                    ...recastLandActions,
                ];
            },
        },

        /**
         * ACTIVATE_MANA_ABILITY — activate a permanent's basic mana ability: tap it, add its
         * `producesMana` to the controller's floating pool. Mana abilities don't
         * use the stack (CR 605.3), so this resolves immediately; but activating
         * one is still an action, so the consecutive-pass count resets.
         *
         * Mana abilities are ALSO legal mid-resolution while a pending choice
         * demands a payment (CR 605.3a) — but only for the chooser, who at that
         * moment doesn't hold priority (nobody does). Hence the forked check
         * below rather than the standard haltedError prefix. (When a non-land
         * activated mana ability exists, ACTIVATE_ABILITY needs this same
         * carve-out.)
         */
        ACTIVATE_MANA_ABILITY: {
            id: 'ACTIVATE_MANA_ABILITY',
            enumerate: (state, playerId) => {
                const out: GameAction[] = [];
                for (const perm of state.fields.battlefield[playerId] || []) {
                    for (const abilityKey of Object.keys(manaOptionsFor(state, perm))) {
                        out.push({ type: 'ACTIVATE_MANA_ABILITY', playerId, payload: abilityKey === 'tap'
                            ? { cardId: perm.id } : { cardId: perm.id, abilityKey } });
                    }
                }
                return out;
            },
            guard: (state, action) => {
                const over = gameOverError(state);
                if (over) return over;
                const pid = action.playerId ?? '';
                const pending = pendingChoice(state);
                if (pending) {
                    if (pid !== pending.counters?.chooser) return pendingChoiceError(state)!;
                } else if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                const cardId = action.payload?.cardId;
                if (typeof cardId !== 'string') return 'Invalid payload. Must contain cardId (string).';
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cardId);
                if (!loc) return `Permanent '${cardId}' not found.`;
                if (loc.fieldName !== 'battlefield') return `'${cardId}' is not on the battlefield.`;
                if (loc.playerId !== pid) return 'You can only tap your own permanents.';
                const card = loc.entity as MtgCardInstance;
                const abilityOptions = manaOptionsFor(state, card);
                const wantedKey = (action.payload?.abilityKey as string | undefined)
                    ?? (abilityOptions['tap'] ? 'tap' : (Object.keys(abilityOptions).length === 1 ? Object.keys(abilityOptions)[0]! : undefined));
                const ability = wantedKey !== undefined ? abilityOptions[wantedKey] : undefined;
                if (!ability) {
                    // manaOptionsFor filters a sick creature's {T} options at the
                    // source (CR 302.6, batch 11 H) — say WHY instead of the
                    // generic no-such-ability message.
                    if (isCreatureNow(state, card) && card.counters?.summoningSickness === true && !hasKeyword(state, card, 'haste')) {
                        return `'${card.name}' has summoning sickness — its {T} abilities are unavailable this turn.`;
                    }
                    return `'${card.name}' has no matching mana ability. (Multi-ability lands need payload.abilityKey.)`;
                }
                if (!ability.noTap && card.counters?.tapped) return `'${card.name}' is already tapped.`;
                // Mana-ability activation costs / exhaust groups (Chromatic
                // Star, Loot's surge).
                // The source can't help pay its own activation cost when the
                // ability taps it (Arena of Glory's exert: {R} must come from
                // elsewhere).
                if (ability.manaCost !== undefined && planAndPay(state, pid, ability.manaCost, ability.noTap ? {} : { excludeSourceId: cardId }) === null) {
                    return `Cannot pay '{${ability.manaCost}}' to activate (floating + untapped sources).`;
                }
                if (ability.exhaustGroup !== undefined && card.counters?.[`exhausted_${ability.exhaustGroup}`] === true) {
                    return 'That exhaust ability has already been activated.';
                }
                // A CREATURE's {T} mana ability respects summoning sickness
                // (CR 302.6) — lands/artifacts are exempt (Birds of Paradise
                // vs Sol Ring, same turn they arrive).
                if (!ability.noTap
                    && isCreatureNow(state, card)
                    && card.counters?.summoningSickness && !hasKeyword(state, card, 'haste')) {
                    return `'${card.name}' has summoning sickness and can't use its {T} ability.`;
                }
                // LED's famous restriction: "Activate only as an instant" — NOT
                // usable inside a payment/choice freeze (the mid-freeze mana
                // carve-out above is exactly what this forbids).
                if (ability.instantSpeedOnly && pending) {
                    return `'${card.name}' can only be activated as an instant — not while a decision is pending.`;
                }
                if (ability.onlyIfControlsSubtype && !controlsAnySubtype(state, pid, ability.onlyIfControlsSubtype)) {
                    return `'${card.name}': activate only if you control a ${ability.onlyIfControlsSubtype.join(' or ')}.`;
                }
                if ((ability.lifeCost ?? 0) > 0 && (state.counters.health[pid] ?? 0) < ability.lifeCost!) {
                    return `Cannot pay ${ability.lifeCost} life.`;
                }
                if (ability.sacrificePermanent) {
                    const chosen = action.payload?.sacrifice;
                    if (typeof chosen !== 'string') return `'${card.name}' requires payload.sacrifice: a ${ability.sacrificePermanent.subtype} you control.`;
                    const perm = (state.fields.battlefield[pid] || []).find(c => c.id === chosen);
                    if (!perm || !currentSubtypes(state, perm).includes(ability.sacrificePermanent.subtype)) {
                        return `'${chosen}' is not a ${ability.sacrificePermanent.subtype} you control.`;
                    }
                }
                if (ability.tapPermanent) {
                    const chosen = action.payload?.tapCost;
                    if (typeof chosen !== 'string') return `'${card.name}' requires payload.tapCost: an untapped ${ability.tapPermanent.type} you control.`;
                    const perm = (state.fields.battlefield[pid] || []).find(c => c.id === chosen);
                    if (!perm) return `'${chosen}' is not a permanent you control.`;
                    if (perm.counters?.tapped) return `'${perm.name}' is already tapped.`;
                    if (!currentTypes(state, perm).includes(ability.tapPermanent.type)) {
                        return `'${perm.name}' is not an untapped ${ability.tapPermanent.type} you control.`;
                    }
                }
                if (ability.removeCounter) {
                    const have = (card.counters?.[ability.removeCounter.counterKey] as number | undefined) ?? 0;
                    if (have < ability.removeCounter.count) {
                        return `'${card.name}' has no ${ability.removeCounter.counterKey} counter to remove.`;
                    }
                }
                if (ability.oncePerTurn && ((card.counters?.[`activations_${wantedKey}`] as number | undefined) ?? 0) >= 1) {
                    return `'${card.name}': that mana ability has already been activated this turn.`;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cardId)!;
                const execOptions = manaOptionsFor(state, loc.entity as MtgCardInstance);
                const execKey = (action.payload?.abilityKey as string | undefined)
                    ?? (execOptions['tap'] ? 'tap' : Object.keys(execOptions)[0]!);
                const ability = execOptions[execKey]!;
                const poolId = ability.restriction === 'creature' ? 'floating_mana_restricted'
                    : ability.restriction === 'chosenType' ? 'floating_mana_typed'
                    : ability.restriction === 'artifact' ? 'floating_mana_artifact'
                    : ability.restriction === 'legendary' ? 'floating_mana_legendary'
                    : ability.hasteRider ? 'floating_mana_haste' : 'floating_mana';
                let pool = (state.counters[poolId] as Record<string, string>)[pid] ?? '';
                const card = loc.entity as MtgCardInstance;
                const actions: GameAction[] = [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                ];
                // Mana-ability activation costs (Chromatic Star's {1}, Loot's
                // {G}) pay NOW — mana abilities never use the stack (CR 605).
                // The payment folds into THIS execute's pool arithmetic (one
                // snapshot — a separate pool write would clobber it).
                if (ability.manaCost !== undefined) {
                    const costPlan = planManaPayment(state, pid, ability.manaCost, ability.noTap ? {} : { excludeSourceId: cardId })!;
                    let costPool = state.counters.floating_mana[pid] ?? '';
                    for (const tap of costPlan.taps) {
                        actions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
                        costPool += tap.produces;
                    }
                    const remainder = payMana(costPool, ability.manaCost)!;
                    if (poolId === 'floating_mana') pool = remainder;
                    else actions.push(modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: remainder }));
                }
                if (ability.exhaustGroup !== undefined) {
                    actions.push(modifyEntityCounter({ entityId: cardId, counterKey: `exhausted_${ability.exhaustGroup}`, operation: 'set', value: true }));
                }
                if (!ability.noTap) {
                    actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'tapped', operation: 'set', value: true }));
                }
                if (ability.discardHand) {
                    // LED: the whole hand goes to its owner's graveyard as part
                    // of the cost — before the mana lands.
                    for (const c of state.fields.hand[pid] || []) {
                        actions.push(moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: (c.owner as string | undefined) ?? pid }));
                    }
                }
                if (ability.sacrificeSource) {
                    actions.push(moveEntity({ entityId: cardId, toField: 'graveyard', toPlayerId: (card.owner as string | undefined) ?? pid }));
                }
                if (ability.exertSource) {
                    // Exert (Arena of Glory): a stun counter keeps it tapped
                    // through its next untap step (the {T} above already tapped it).
                    actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'stun', operation: 'add', value: 1 }));
                }
                if (ability.sacrificePermanent) {
                    const chosen = action.payload!.sacrifice as string;
                    const perm = (state.fields.battlefield[pid] || []).find(c => c.id === chosen);
                    if (perm) {
                        actions.push(isCreatureNow(state, perm)
                            ? { type: 'CREATURE_DIED', payload: { entityId: chosen, toZone: 'graveyard', controllerId: pid, permanentType: 'creature' } }
                            : moveEntity({ entityId: chosen, toField: 'graveyard', toPlayerId: (perm.owner as string | undefined) ?? pid }));
                    }
                }
                if (ability.tapPermanent) {
                    // The cost taps a CHOSEN artifact (Urza) — not the source
                    // (which is spared via noTap).
                    actions.push(modifyEntityCounter({ entityId: action.payload!.tapCost as string, counterKey: 'tapped', operation: 'set', value: true }));
                }
                if (ability.removeCounter) {
                    actions.push(modifyEntityCounter({ entityId: cardId, counterKey: ability.removeCounter.counterKey, operation: 'add', value: -ability.removeCounter.count }));
                }
                if ((ability.lifeCost ?? 0) > 0) {
                    actions.push(modifyCounter({ counterId: 'health', playerId: pid, operation: 'add', value: -ability.lifeCost! }));
                }
                if ((ability.selfDamage ?? 0) > 0) {
                    actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: pid, amount: ability.selfDamage, sourceId: cardId } });
                }
                const produced = ability.producesDynamic ? ability.producesDynamic(state, pid, action.payload as Record<string, unknown> | undefined) : ability.produces;
                if (ability.oncePerTurn) {
                    actions.push(modifyEntityCounter({ entityId: cardId, counterKey: `activations_${execKey}`, operation: 'add', value: 1 }));
                }
                // Mana-production bonus (Nissa's "tap a Forest for mana → an
                // additional {G}", Badgermole's "tap a creature for mana → +{G}"):
                // each controlled granter whose condition matches the TAPPED
                // permanent appends its bonus to the SAME pool. Static — read at
                // production time, no trigger/stack.
                let bonus = '';
                for (const perm of state.fields.battlefield[pid] || []) {
                    if (perm.id === cardId || perm.counters?.abilitiesLost === true) continue;
                    const b = getCardBehavior(getMtgDsl(), perm).manaProductionBonus;
                    if (!b) continue;
                    if ((b.whenSubtype && currentSubtypes(state, card).includes(b.whenSubtype))
                        || (b.whenCreature && isCreatureNow(state, card))) {
                        bonus += b.add;
                    }
                }
                if (poolId === 'floating_mana_typed') {
                    // Cavern: the typed pool is a `Type:symbols` CSV keyed by
                    // THIS source's chosen type — append under its entry.
                    const chosen = (card.counters?.chosenType as string | undefined) ?? '';
                    const entries = parseTypedPool(pool);
                    const home = entries.find(e => e.type === chosen);
                    if (home) home.symbols += produced + bonus;
                    else entries.push({ type: chosen, symbols: produced + bonus });
                    actions.push(modifyCounter({ counterId: poolId, playerId: pid, operation: 'set', value: serializeTypedPool(entries) }));
                } else {
                    actions.push(modifyCounter({ counterId: poolId, playerId: pid, operation: 'set', value: pool + produced + bonus }));
                }
                return actions;
            },
        },

        /**
         * CHANNEL_MANA — the Channel sorcery's granted player-level mana ability
         * ("any time you could activate a mana ability, you may pay 1 life. If you
         * do, add {C}."). A PLAYER ability, not a permanent's, so it can't ride
         * ACTIVATE_MANA_ABILITY (which is keyed to a battlefield source). Gated on
         * a 'channel' permission row (registered until end of turn by the sorcery),
         * it shares that action's timing carve-out: legal whenever a mana ability
         * is — under priority, OR mid-resolution for a chooser owing a payment.
         * Repeatable while life lasts (paying at 1 life is legal → 0 → you lose).
         */
        CHANNEL_MANA: {
            id: 'CHANNEL_MANA',
            enumerate: (state, playerId) =>
                (state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'channel' && e.targetId === playerId)
                && (state.counters.health[playerId] ?? 0) >= 1
                    ? [{ type: 'CHANNEL_MANA', playerId }]
                    : [],
            guard: (state, action) => {
                const over = gameOverError(state);
                if (over) return over;
                const pid = action.playerId ?? '';
                const pending = pendingChoice(state);
                if (pending) {
                    if (pid !== pending.counters?.chooser) return pendingChoiceError(state)!;
                } else if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                if (!(state.effects ?? []).some(e => e.kind === 'permission' && e.key === 'channel' && e.targetId === pid)) {
                    return "You have no Channel mana ability this turn.";
                }
                if ((state.counters.health[pid] ?? 0) < 1) return 'Cannot pay 1 life.';
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const pool = state.counters.floating_mana[pid] ?? '';
                return [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                    modifyCounter({ counterId: 'health', playerId: pid, operation: 'add', value: -1 }),
                    modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: pool + 'C' }),
                ];
            },
        },

        /**
         * ADD_FLOATING_MANA — the effect-side mana-production chokepoint (Dark
         * Ritual, Manamorphose, Chandra's +1, …). Appends `pips` to a player's
         * mana pool as a RELATIVE write (MODIFY_COUNTER 'add' on a string counter
         * concatenates). Relative-append is load-bearing, not cosmetic: two
         * productions computed against ONE snapshot (sibling actions, or two
         * trigger handles in one settle pass) must BOTH land — an absolute
         * `set` of "snapshot pool + pips" would clobber (spec §4.1a, THE
         * SIMULTANEITY LAW: cumulative math is a relative add, never a set).
         * `poolId` routes to a restricted/combat pool when the card produces one
         * (Firebending's `floating_mana_combat`). Internal-only: emitted by the
         * `addFloatingMana` helper from card effects, never dispatched by a player.
         */
        ADD_FLOATING_MANA: {
            id: 'ADD_FLOATING_MANA',
            guard: internalOnly,
            execute: (_state, action) => {
                const pid = action.playerId!;
                const pips = action.payload!.pips as string;
                const poolId = (action.payload!.poolId as 'floating_mana' | 'floating_mana_restricted'
                    | 'floating_mana_artifact' | 'floating_mana_legendary' | 'floating_mana_combat'
                    | 'floating_mana_haste' | undefined) ?? 'floating_mana';
                if (pips === '') return [];
                return [modifyCounter({ counterId: poolId, playerId: pid, operation: 'add', value: pips })];
            },
        },

        /**
         * CYCLE_CARD — cycling (CR 702.29): discard the card from hand for its
         * cycling cost and put a draw ability on the stack (cycling IS an
         * activated ability — respondable; the draw happens on resolution).
         * Usable any time its owner holds priority, like an instant.
         */
        CYCLE_CARD: {
            id: 'CYCLE_CARD',
            enumerate: (state, playerId) => (state.fields.hand[playerId] || [])
                .filter(c => getCardBehavior(getMtgDsl(), c).cycling)
                .map(c => ({ type: 'CYCLE_CARD', playerId, payload: { cardId: c.id } })),
            guard: (state, action) => {
                const halted = haltedError(state);
                if (halted) return halted;
                const pid = action.playerId ?? '';
                if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                const cardId = action.payload?.cardId;
                if (typeof cardId !== 'string') return 'Invalid payload. Must contain cardId (string).';
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId);
                if (!card) return `Card '${cardId}' is not in player '${pid}' hand.`;
                const cycling = getCardBehavior(getMtgDsl(), card).cycling;
                if (!cycling) return `'${card.name}' has no cycling cost.`;
                if (planManaPayment(state, pid, cycling.cost) === null) {
                    return `Cannot pay cycling cost '${cycling.cost}' — not enough mana (floating + untapped sources).`;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId)!;
                const cycling = getCardBehavior(getMtgDsl(), card).cycling!;
                const pool = state.counters.floating_mana[pid] ?? '';
                const plan = planManaPayment(state, pid, cycling.cost)!;
                let effectivePool = pool;
                const actions: GameAction[] = [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                ];
                for (const tap of plan.taps) {
                    actions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
                    effectivePool += tap.produces;
                }
                actions.push(modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: payMana(effectivePool, cycling.cost)! }));
                // Discard is part of the COST — the card is gone before the
                // draw ability is even on the stack.
                // Cycling IS a discard (CR 702.29a) — route through DISCARD_CARD
                // so "whenever you discard" triggers (Marauding Mako, Ivora)
                // fire. Same end state as a direct move to graveyard.
                actions.push({ type: 'DISCARD_CARD', playerId: pid, payload: { playerId: pid, cardId } });
                // Typecycling (Eagles of the North's plainscycling) searches
                // instead of drawing; plain cycling draws.
                actions.push(...mintAbilityOnStack(state,
                    cycling.search ? 'cycling_search' : 'cycling_draw', cardId, pid, [], cardId,
                    cycling.search ? { subtypes: JSON.stringify(cycling.search.subtypes) } : {}));
                // "When you cycle this card" (CR 702.29e — Vizier of Tumbling
                // Sands): mint the card's own lifted ability beside the draw.
                // A targeted one goes out `targetsPending` + its aim choice
                // (the targeted-trigger pattern), and is skipped entirely when
                // no target exists (the empty-universe-skip discipline).
                const ct = getCardBehavior(getMtgDsl(), card).cycleTrigger;
                if (ct) {
                    if (ct.aimChoiceKey) {
                        if (state.players.some(p => (state.fields.battlefield[p] || []).length > 0)) {
                            actions.push(
                                ...mintAbilityOnStack(state, abilityTemplateId(card.entityId, ct.abilityKey),
                                    cardId, pid, [], `${cardId}_cycle`, { targetsPending: true }),
                                ...postChoice(state, choiceTemplateId(card.entityId, ct.aimChoiceKey), pid, {}, `${cardId}_cycle`),
                            );
                        }
                    } else {
                        actions.push(...mintAbilityOnStack(state, abilityTemplateId(card.entityId, ct.abilityKey),
                            cardId, pid, [], `${cardId}_cycle`));
                    }
                }
                return actions;
            },
        },

        /**
         * CHANNEL_CARD — channel (Boseiju, Otawara): discard the card from
         * hand for its channel cost and put its channel effect on the stack
         * as a respondable ability. Instant speed (any time with priority).
         */
        CHANNEL_CARD: {
            id: 'CHANNEL_CARD',
            enumerate: (state, playerId) => {
                const out: GameAction[] = [];
                for (const c of state.fields.hand[playerId] || []) {
                    const channel = getCardBehavior(getMtgDsl(), c).channel;
                    if (!channel) continue;
                    if (channel.validateTargets) {
                        // Targeted channel (Otawara, Boseiju): offer one shape per
                        // legal target so the client can build its target list —
                        // mirrors ACTIVATE_ABILITY. Without the expansion the client
                        // has no legal targets to compose and channel is unreachable
                        // (the card only offers its land play).
                        for (const t of enumTargetUniverse(state)) {
                            out.push({ type: 'CHANNEL_CARD', playerId, payload: { cardId: c.id, targets: [t] } });
                        }
                    } else {
                        out.push({ type: 'CHANNEL_CARD', playerId, payload: { cardId: c.id, targets: [] } });
                    }
                }
                return out;
            },
            guard: (state, action) => {
                const halted = haltedError(state);
                if (halted) return halted;
                const pid = action.playerId ?? '';
                if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                const cardId = action.payload?.cardId;
                if (typeof cardId !== 'string') return 'Invalid payload. Must contain cardId (string).';
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId);
                if (!card) return `Card '${cardId}' is not in player '${pid}' hand.`;
                const channel = getCardBehavior(getMtgDsl(), card).channel;
                if (!channel) return `'${card.name}' has no channel ability.`;
                const cost = typeof channel.cost === 'function' ? channel.cost(state, pid) : channel.cost;
                if (planManaPayment(state, pid, cost) === null) {
                    return `Cannot pay channel cost '${cost}' — not enough mana (floating + untapped sources).`;
                }
                if (channel.validateTargets) {
                    const targets = action.payload?.targets;
                    if (!Array.isArray(targets) || targets.some(t => typeof t !== 'string')) {
                        return `'${card.name}' channel requires targets (string[]).`;
                    }
                    const r = channel.validateTargets(state, targets as string[], pid, { id: card.id });
                    if (r !== true) return r;
                    const restricted = targetingRestrictionError(state, targets as string[], pid);
                    if (restricted) return restricted;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId)!;
                const channel = getCardBehavior(getMtgDsl(), card).channel!;
                const cost = typeof channel.cost === 'function' ? channel.cost(state, pid) : channel.cost;
                const pool = state.counters.floating_mana[pid] ?? '';
                const plan = planManaPayment(state, pid, cost)!;
                let effectivePool = pool;
                const actions: GameAction[] = [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                ];
                for (const tap of plan.taps) {
                    actions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
                    effectivePool += tap.produces;
                }
                actions.push(modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: payMana(effectivePool, cost)! }));
                // The discard is the COST; the effect is a respondable stack
                // ability minted from the card's lifted channel template.
                actions.push({ type: 'DISCARD_CARD', payload: { playerId: pid, cardId } });
                actions.push(...mintAbilityOnStack(state, abilityTemplateId(card.entityId, 'channel'),
                    cardId, pid, (action.payload!.targets as string[] | undefined) ?? [], cardId));
                return actions;
            },
        },

        /**
         * PLOT_CARD — plot (CR 702.164): a sorcery-speed special action. Pay the
         * plot cost and exile the card from hand; it becomes castable FREE from
         * exile on a LATER turn (the deferred-cast grant, cost ''). Plot only as
         * a sorcery (your turn, a main phase, empty stack).
         */
        PLOT_CARD: {
            id: 'PLOT_CARD',
            enumerate: (state, playerId) => {
                if (state.counters.priority !== playerId || playerId !== state.turnState.activePlayerId) return [];
                if (state.turnState.phaseId !== 'main1' && state.turnState.phaseId !== 'main2') return [];
                if (state.fields.stack.length > 0) return [];
                return (state.fields.hand[playerId] || [])
                    .filter(c => getCardBehavior(getMtgDsl(), c).plot)
                    .map(c => ({ type: 'PLOT_CARD', playerId, payload: { cardId: c.id } }));
            },
            guard: (state, action) => {
                const halted = haltedError(state);
                if (halted) return halted;
                const pid = action.playerId ?? '';
                if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                if (pid !== state.turnState.activePlayerId) return 'You can only plot during your own turn.';
                if (state.turnState.phaseId !== 'main1' && state.turnState.phaseId !== 'main2') {
                    return `Plot only as a sorcery (a main phase, current: '${state.turnState.phaseId}').`;
                }
                if (state.fields.stack.length > 0) return 'Plot only as a sorcery (the stack must be empty).';
                const cardId = action.payload?.cardId;
                if (typeof cardId !== 'string') return 'Invalid payload. Must contain cardId (string).';
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId);
                if (!card) return `Card '${cardId}' is not in player '${pid}' hand.`;
                const plot = getCardBehavior(getMtgDsl(), card).plot;
                if (!plot) return `'${card.name}' has no plot ability.`;
                if (planManaPayment(state, pid, plot.cost) === null) {
                    return `Cannot pay plot cost '${plot.cost}' — not enough mana (floating + untapped sources).`;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId)!;
                const plot = getCardBehavior(getMtgDsl(), card).plot!;
                const pool = state.counters.floating_mana[pid] ?? '';
                const plan = planManaPayment(state, pid, plot.cost)!;
                let effectivePool = pool;
                const actions: GameAction[] = [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                ];
                for (const tap of plan.taps) {
                    actions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
                    effectivePool += tap.produces;
                }
                actions.push(modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: payMana(effectivePool, plot.cost)! }));
                // Exile from hand + the FREE later-turn recast grant (plot: '').
                actions.push(moveEntity({ entityId: cardId, toField: 'exile', toPlayerId: (card.owner as string | undefined) ?? pid }));
                actions.push(...stampDeferredCast(cardId, '', state.turnState.turnNumber + 1));
                return actions;
            },
        },

        /**
         * FORETELL_CARD — foretell (CR 702.143): a special action available any
         * time you have priority during your turn. Pay {2} (the exile cost) and
         * exile the card FACE DOWN from hand; cast it from exile for its foretell
         * cost on a LATER turn. Face down = a per-entity `visibility:'owner'`
         * override (set while the card is still in hidden hand, so the opponent
         * never learns which card it was) — the card sits in ordinary exile but
         * shows opponents only a stub. CAST_SPELL clears the override on cast
         * (the spell goes public on the stack).
         */
        FORETELL_CARD: {
            id: 'FORETELL_CARD',
            enumerate: (state, playerId) => {
                if (state.counters.priority !== playerId || playerId !== state.turnState.activePlayerId) return [];
                return (state.fields.hand[playerId] || [])
                    .filter(c => getCardBehavior(getMtgDsl(), c).foretell)
                    .map(c => ({ type: 'FORETELL_CARD', playerId, payload: { cardId: c.id } }));
            },
            guard: (state, action) => {
                const halted = haltedError(state);
                if (halted) return halted;
                const pid = action.playerId ?? '';
                if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                if (pid !== state.turnState.activePlayerId) return 'You can only foretell during your own turn.';
                const cardId = action.payload?.cardId;
                if (typeof cardId !== 'string') return 'Invalid payload. Must contain cardId (string).';
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId);
                if (!card) return `Card '${cardId}' is not in player '${pid}' hand.`;
                const foretell = getCardBehavior(getMtgDsl(), card).foretell;
                if (!foretell) return `'${card.name}' has no foretell ability.`;
                if (planManaPayment(state, pid, foretell.exileCost) === null) {
                    return `Cannot pay foretell cost '${foretell.exileCost}' — not enough mana (floating + untapped sources).`;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const card = (state.fields.hand[pid] || []).find(c => c.id === cardId)!;
                const foretell = getCardBehavior(getMtgDsl(), card).foretell!;
                const pool = state.counters.floating_mana[pid] ?? '';
                const plan = planManaPayment(state, pid, foretell.exileCost)!;
                let effectivePool = pool;
                const actions: GameAction[] = [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                ];
                for (const tap of plan.taps) {
                    actions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
                    effectivePool += tap.produces;
                }
                actions.push(modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: payMana(effectivePool, foretell.exileCost)! }));
                // Stamp face-down FIRST (while still in hidden hand, so the move
                // that follows leaks no identity), then exile + the later-turn
                // recast grant at the foretell cost. Visible only to its owner.
                const owner = (card.owner as string | undefined) ?? pid;
                actions.push(setEntityVisibility({ entityId: cardId, visibility: [owner] }));
                actions.push(moveEntity({ entityId: cardId, toField: 'exile', toPlayerId: owner }));
                actions.push(...stampDeferredCast(cardId, foretell.castCost, state.turnState.turnNumber + 1));
                return actions;
            },
            // Foretell is SECRET: the opponent sees that you foretold a card
            // (public), never WHICH — the card came straight from your hidden
            // hand. Blank the cardId for anyone who can't see it right now.
            // (Contrast PLOT, which exiles face UP — its cardId stays public.)
            redactDelta: (action, canSee) => {
                const cardId = action.payload?.cardId as string | undefined;
                return !cardId || canSee(cardId) ? action : { ...action, payload: { ...action.payload, cardId: '' } };
            },
        },

        /**
         * TURN_FACE_UP — a SPECIAL ACTION (CR 116.2f / 708.9), doesn't use the
         * stack: any time its controller has priority they may turn a face-down
         * permanent face up by paying the real card's mana cost, IF it is a
         * creature card (manifest — a non-creature manifested card can't be
         * turned up this way). Clears `faceDown` (the characteristic fns snap
         * back to the real card) and registers the real card's abilities (a
         * face-down permanent had none). Not an "enters" event — no ETB.
         */
        TURN_FACE_UP: {
            id: 'TURN_FACE_UP',
            enumerate: (state, playerId) => {
                if (state.counters.priority !== playerId || haltedError(state)) return [];
                return (state.fields.battlefield[playerId] || [])
                    .filter(c => c.counters?.faceDown === true)
                    .filter(c => {
                        const real = getCardBehavior(getMtgDsl(), c);
                        return real.types.includes('creature') && real.manaCost !== undefined
                            && planAndPay(state, playerId, real.manaCost) !== null;
                    })
                    .map(c => ({ type: 'TURN_FACE_UP', playerId, payload: { cardId: c.id } }));
            },
            guard: (state, action) => {
                const halted = haltedError(state);
                if (halted) return halted;
                const pid = action.playerId ?? '';
                if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                const cardId = action.payload?.cardId;
                if (typeof cardId !== 'string') return 'Invalid payload. Must contain cardId (string).';
                const card = (state.fields.battlefield[pid] || []).find(c => c.id === cardId);
                if (!card) return `'${cardId}' is not a permanent you control.`;
                if (card.counters?.faceDown !== true) return `'${cardId}' is not face down.`;
                const real = getCardBehavior(getMtgDsl(), card);
                if (!real.types.includes('creature')) {
                    return 'Only a face-down creature card can be turned face up this way.';
                }
                if (real.manaCost === undefined || planAndPay(state, pid, real.manaCost) === null) {
                    return `Cannot pay '${real.name}' mana cost to turn it face up (floating + untapped sources).`;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const cardId = action.payload!.cardId as string;
                const card = (state.fields.battlefield[pid] || []).find(c => c.id === cardId)!;
                const real = getCardBehavior(getMtgDsl(), card);
                return [
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                    ...planAndPay(state, pid, real.manaCost!)!,
                    // Clear face-down FIRST, then register the now-live abilities.
                    modifyEntityCounter({ entityId: cardId, counterKey: 'faceDown', operation: 'set', value: false }),
                    ...registerPrintedAbilities(cardId, card.entityId),
                ];
            },
        },

        /**
         * CAST_PREPARED_SPELL — prepare (MH3): a PREPARED battlefield permanent
         * may cast a COPY of its back-face spell (`spellFace`, lifted to the
         * `<cardId>_spell` template). The copy is a token minted onto the stack
         * that resolves via the ordinary RESOLVE_TOP_OF_STACK path and then
         * ceases to exist (a token off the battlefield). Casting UNPREPARES the
         * source (clears its `prepared` counter). The back face keeps its own
         * timing (a sorcery-face copy is sorcery-speed) and pays its own mana.
         *
         * It bumps the spells-cast counters and emits the semantic SPELL_CAST
         * event, so "whenever you cast a spell" watchers (prowess, artifact-
         * cast) fire on the copy exactly as they would for a hand cast.
         *
         * payload: { sourceId, targets? } — sourceId names the prepared permanent.
         */
        CAST_PREPARED_SPELL: {
            id: 'CAST_PREPARED_SPELL',
            enumerate: (state, playerId) => {
                if (state.counters.priority !== playerId) return [];
                const out: GameAction[] = [];
                for (const perm of state.fields.battlefield[playerId] || []) {
                    if (perm.counters?.prepared !== true) continue;
                    const spellTid = preparedSpellTemplateId(perm.entityId);
                    const spellDef = getMtgDsl().cards?.[spellTid];
                    if (!spellDef) continue;
                    const behavior = getBehaviorByTemplateId(getMtgDsl(), spellTid);
                    out.push({ type: 'CAST_PREPARED_SPELL', playerId, payload: { sourceId: perm.id, targets: [] } });
                    if (behavior.validateTargets) {
                        for (const t of enumTargetUniverse(state)) {
                            out.push({ type: 'CAST_PREPARED_SPELL', playerId, payload: { sourceId: perm.id, targets: [t] } });
                        }
                    }
                }
                return out;
            },
            guard: (state, action) => {
                const halted = haltedError(state);
                if (halted) return halted;
                const pid = action.playerId ?? '';
                if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                const sourceId = action.payload?.sourceId;
                if (typeof sourceId !== 'string') return 'Invalid payload. Must contain sourceId (string).';
                const source = (state.fields.battlefield[pid] || []).find(c => c.id === sourceId);
                if (!source) return `'${sourceId}' is not a permanent you control.`;
                if (source.counters?.prepared !== true) return `'${source.name}' is not prepared.`;
                const spellTid = preparedSpellTemplateId(source.entityId);
                const spellDef = getMtgDsl().cards?.[spellTid];
                if (!spellDef) return `'${source.name}' has no prepared spell.`;
                const behavior = getBehaviorByTemplateId(getMtgDsl(), spellTid);
                // The back face keeps its own timing (sorcery-speed for a
                // sorcery face; anytime for an instant).
                if (behavior.validateCast) {
                    const timing = behavior.validateCast(state, source, pid);
                    if (timing !== true) return timing;
                }
                if (planManaPayment(state, pid, behavior.manaCost ?? '') === null) {
                    return `Cannot pay '${spellDef.name}' cost '${behavior.manaCost ?? ''}' — not enough mana (floating + untapped sources).`;
                }
                if (behavior.validateTargets) {
                    const targets = action.payload?.targets ?? [];
                    if (!Array.isArray(targets) || targets.some(t => typeof t !== 'string')) {
                        return `'${spellDef.name}' targets must be string[].`;
                    }
                    const result = behavior.validateTargets(state, targets as string[], pid, { id: source.id });
                    if (result !== true) return result;
                    const restricted = targetingRestrictionError(state, targets as string[], pid, cardColors(behavior), behavior.types);
                    if (restricted) return restricted;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const source = (state.fields.battlefield[pid] || []).find(c => c.id === action.payload!.sourceId)!;
                const spellTid = preparedSpellTemplateId(source.entityId);
                const spellDef = getMtgDsl().cards![spellTid]!;
                const behavior = getBehaviorByTemplateId(getMtgDsl(), spellTid);
                const cost = behavior.manaCost ?? '';
                const targets = (action.payload!.targets as string[] | undefined) ?? [];
                const pool = state.counters.floating_mana[pid] ?? '';
                const plan = planManaPayment(state, pid, cost)!;
                let effectivePool = pool;
                const actions: GameAction[] = [
                    // Unprepare the source (CR: "Doing so unprepares it").
                    modifyEntityCounter({ entityId: source.id, counterKey: 'prepared', operation: 'set', value: false }),
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                ];
                for (const tap of plan.taps) {
                    actions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
                    effectivePool += tap.produces;
                }
                actions.push(modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: payMana(effectivePool, cost)! }));
                // Casting a copy is a cast — it counts for storm / magecraft-
                // by-count (spells_cast_this_turn is read for those).
                actions.push(modifyCounter({ counterId: 'spells_cast_this_turn', playerId: pid, operation: 'add', value: 1 }));
                actions.push(modifyCounter({ counterId: 'spells_cast_this_game', playerId: pid, operation: 'add', value: 1 }));
                // Mint the copy as a token spell on the stack (entityId = the
                // lifted spell template), carrying controller + targets.
                const { actions: mintActions, ids } = mintSpellCopiesOnStack(
                    state,
                    { id: source.id, entityId: spellTid, name: spellDef.name, types: spellDef.types } as MtgCardInstance,
                    pid, 1, source.id,
                    { counterOverrides: { controller: pid, targets: targets.join(',') } },
                );
                actions.push(...mintActions);
                // Ward challenges on any warded target the copy aims at
                // (anchored to the minted copy so an unpaid ward counters it).
                actions.push(...wardChallenges(state, pid, targets, ids[0]!, 'spell'));
                // The semantic "a spell was cast" event — the copy IS cast, so
                // prowess/artifact-cast/etc. fire on it (payload mirrors the
                // CAST_SPELL shape; cardId is the minted copy on the stack).
                actions.push({ type: 'SPELL_CAST', playerId: pid, payload: { playerId: pid, cardId: ids[0]!, targets } });
                return actions;
            },
        },

        /**
         * ACTIVATE_ABILITY — activate a permanent's non-mana activated ability:
         * pay its cost (mana; tap if `tapCost`; respect once-per-turn limits) and
         * put the ability ON THE STACK as a pseudo-entity (CR 601.2/602: activated
         * abilities are respondable stack objects, unlike mana abilities). It
         * resolves via the ordinary RESOLVE_TOP_OF_STACK path and then ceases to
         * exist. Ability defs are card templates (`types: ['ability']`) linked from
         * the permanent's `abilities` list.
         *
         * payload: { sourceId, abilityKey, targets? } — abilityKey names an entry
         * in the source card's inline `abilities` map.
         */
        ACTIVATE_ABILITY: {
            id: 'ACTIVATE_ABILITY',
            enumerate: (state, playerId) => {
                if (state.counters.priority !== playerId) return [];
                const out: GameAction[] = [];
                for (const perm of state.fields.battlefield[playerId] || []) {
                    const behavior = getCardBehavior(getMtgDsl(), perm);
                    for (const [abilityKey, inline] of Object.entries(behavior.abilities ?? {})) {
                        if (inline.activated === false) continue;
                        const template = getMtgDsl().cards?.[abilityTemplateId(perm.entityId, abilityKey)];
                        if (!template) continue;
                        // X-cost abilities: offer x=1 (a single-target probe for
                        // xTargets abilities); clients compose larger X, same
                        // contract as X spells.
                        const hasX = (parseCost(template.manaCost ?? '').x ?? 0) > 0;
                        const xPayload = hasX ? { x: 1 } : {};
                        // costComponents (crew/saddle's tapCreatures, …) must ride a
                        // REPRESENTATIVE payment or the guard-filter (availableActions)
                        // drops the whole offer and the ability is unreachable —
                        // mirrors enumCastShapes. null ⇒ not payable right now; clients
                        // recompose which creatures pay.
                        const payPayload = representativeAbilityPayment(state, playerId, template, perm.id);
                        if (payPayload === null) continue;
                        // the guard reads payload.payment.<kind>; wrap the
                        // representative components under `payment` (omit when empty).
                        const payWrap = Object.keys(payPayload).length > 0 ? { payment: payPayload } : {};
                        if (template.validateTargets) {
                            // Ability-level arity (types.ts): offers stay SINGLES,
                            // stamped so the client composes multi-target
                            // declarations (Goblin Welder's two targets — the Pest
                            // disease on the ability axis, retrospective G2).
                            const abArity = template.targetArity
                                ? { maxTargets: template.targetArity.max, ...(template.targetArity.min ? { minTargets: template.targetArity.min } : {}) }
                                : {};
                            for (const t of enumTargetUniverse(state)) {
                                out.push({ type: 'ACTIVATE_ABILITY', playerId, payload: { sourceId: perm.id, abilityKey, targets: [t], ...xPayload, ...payWrap, ...abArity } });
                            }
                        } else {
                            out.push({ type: 'ACTIVATE_ABILITY', playerId, payload: { sourceId: perm.id, abilityKey, targets: [], ...xPayload, ...payWrap } });
                        }
                    }
                    // Retained ability ("except it has this ability"): a
                    // permanent stamped retainedAbilityFrom offers that
                    // template's abilities under grantedFrom (a copied Stage
                    // can copy again).
                    const retainedFrom = perm.counters?.retainedAbilityFrom as string | undefined;
                    if (retainedFrom !== undefined && retainedFrom !== perm.entityId) {
                        for (const [abilityKey, ab] of Object.entries(getMtgDsl().cards?.[retainedFrom]?.abilities ?? {})) {
                            if (ab.activated === false) continue;
                            const template = getMtgDsl().cards?.[abilityTemplateId(retainedFrom, abilityKey)];
                            if (!template) continue;
                            const payRetained = representativeAbilityPayment(state, playerId, template, perm.id);
                            if (payRetained === null) continue;
                            const payWrapR = Object.keys(payRetained).length > 0 ? { payment: payRetained } : {};
                            if (template.validateTargets) {
                                for (const t of enumTargetUniverse(state)) {
                                    out.push({ type: 'ACTIVATE_ABILITY', playerId, payload: { sourceId: perm.id, abilityKey, grantedFrom: retainedFrom, targets: [t], ...payWrapR } });
                                }
                            } else {
                                out.push({ type: 'ACTIVATE_ABILITY', playerId, payload: { sourceId: perm.id, abilityKey, grantedFrom: retainedFrom, targets: [], ...payWrapR } });
                            }
                        }
                    }
                    // Graft (graftsExiledAbilities): a recipient permanent also
                    // offers the (non-mana) activated abilities of the donor
                    // cards, resolved against the DONOR's template. Mana abilities
                    // graft through manaOptionsFor/ACTIVATE_MANA_ABILITY.
                    if (isGraftRecipient(state, perm, playerId)) {
                        for (const donor of graftDonorTemplates(state, playerId)) {
                            const donorDef = getMtgDsl().cards?.[donor];
                            for (const [abilityKey, ab] of Object.entries(donorDef?.abilities ?? {})) {
                                if (ab.activated === false) continue;
                                const template = getMtgDsl().cards?.[abilityTemplateId(donor, abilityKey)];
                                if (!template) continue;
                                const hasX = (parseCost(template.manaCost ?? '').x ?? 0) > 0;
                                const xPayload = hasX ? { x: 1 } : {};
                                if (template.validateTargets) {
                                    for (const t of enumTargetUniverse(state)) {
                                        out.push({ type: 'ACTIVATE_ABILITY', playerId, payload: { sourceId: perm.id, abilityKey, grantedFrom: donor, targets: [t], ...xPayload } });
                                    }
                                } else {
                                    out.push({ type: 'ACTIVATE_ABILITY', playerId, payload: { sourceId: perm.id, abilityKey, grantedFrom: donor, targets: [], ...xPayload } });
                                }
                            }
                        }
                    }
                }
                return out;
            },
            guard: (state, action) => {
                const halted = haltedError(state);
                if (halted) return halted;
                const pid = action.playerId ?? '';
                if (pid !== state.counters.priority) {
                    return `Player '${pid}' does not have priority (current: '${state.counters.priority}')`;
                }
                const sourceId = action.payload?.sourceId;
                const abilityKey = action.payload?.abilityKey;
                if (typeof sourceId !== 'string' || typeof abilityKey !== 'string') {
                    return 'Invalid payload. Must contain sourceId and abilityKey (strings).';
                }
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, sourceId);
                if (!loc) return `'${sourceId}' was not found.`;
                const source = loc.entity as MtgCardInstance;
                const sourceBehavior = getCardBehavior(getMtgDsl(), source);
                // Graft (graftsExiledAbilities): `grantedFrom` names a DONOR card
                // template whose ability this recipient borrows. Validate the grant,
                // then resolve the ability against the donor's def/lifted template —
                // the RECIPIENT stays the source (its taps, colors, counters gate).
                const grantedFrom = action.payload?.grantedFrom as string | undefined;
                if (grantedFrom !== undefined) {
                    // Retained ability ("except it has this ability" — a copied
                    // Thespian's Stage keeps its own copy ability): the stamp
                    // names the template whose abilities the instance keeps.
                    const retained = source.counters?.retainedAbilityFrom === grantedFrom;
                    if (!retained) {
                        if (!isGraftRecipient(state, source, pid)) {
                            return `'${source.name}' is not a creature you control with a +1/+1 counter.`;
                        }
                        if (!graftDonorTemplates(state, pid).includes(grantedFrom)) {
                            return `'${grantedFrom}' is not a card exiled with a graft-source you control.`;
                        }
                    }
                }
                const abilityOwner = grantedFrom ?? source.entityId;
                const inline = getMtgDsl().cards?.[abilityOwner]?.abilities?.[abilityKey];
                // Graveyard-activated abilities (unearth, eternalize, Seasoned
                // Pyromancer's token ability) opt in via activateFromGraveyard;
                // every other ability must be activated from the battlefield.
                const gyActivated = inline?.activateFromGraveyard === true && loc.fieldName === 'graveyard';
                if (loc.fieldName !== 'battlefield' && !gyActivated) return `'${sourceId}' is not on the battlefield.`;
                // Rule-changing activation vetoes (Grand Abolisher) — the
                // castProhibitionError mirror. Mana abilities route through
                // ACTIVATE_MANA_ABILITY and are not consulted (divergence
                // noted on the card).
                const activationVeto = activateProhibitionError(state, pid, source);
                if (activationVeto) return activationVeto;
                if (loc.playerId !== pid) return 'You can only activate abilities of your own permanents.';
                if (source.counters?.abilitiesLost === true) {
                    return `'${source.name}' has lost all abilities.`;
                }
                if (!inline) return `'${source.name}' has no ability '${abilityKey}'.`;
                if (inline.activated === false) {
                    return `'${source.name}' ability '${abilityKey}' is a triggered ability, not an activated one.`;
                }
                const ability = getMtgDsl().cards?.[abilityTemplateId(abilityOwner, abilityKey)];
                if (!ability) return `Ability template for '${abilityKey}' was not lifted — check liftInlineAbilities.`;

                if (ability.tapCost) {
                    if (source.counters?.tapped) return `'${source.name}' is already tapped.`;
                    // Summoning sickness gates {T} abilities of CREATURES only
                    // (CR 302.6, read through live types — an artifact or
                    // Urza's Saga taps the turn it arrives; a flipped-in Kiki
                    // does not).
                    if (isCreatureNow(state, source)
                        && source.counters?.summoningSickness && !hasKeyword(state, source, 'haste')) {
                        return `'${source.name}' has summoning sickness and can't use {T} abilities.`;
                    }
                }
                if (ability.oncePerTurn && ((source.counters?.[`activations_${abilityKey}`] as number | undefined) ?? 0) >= 1) {
                    return `'${ability.name}' has already been activated this turn.`;
                }
                // Exhaust (Loot): once EVER — the latch never resets.
                if (ability.exhaust && source.counters?.[`exhausted_${abilityKey}`] === true) {
                    return `'${ability.name}' is an exhaust ability and has already been activated.`;
                }
                // The Wandering Emperor: loyalty at instant speed while she
                // ENTERED THIS TURN (the chokepoint's enteredOnTurn stamp —
                // exact, unlike summoning sickness which persists into the
                // opponent's turn).
                const instantLoyalty = ability.loyaltyCost !== undefined
                    && sourceBehavior.loyaltyAtInstantSpeed === true
                    && source.counters?.enteredOnTurn === state.turnState.turnNumber;
                if ((ability.sorceryOnly || ability.loyaltyCost !== undefined) && !instantLoyalty) {
                    if (pid !== state.turnState.activePlayerId) {
                        return `'${ability.name}' can only be activated during your own turn.`;
                    }
                    if (state.turnState.phaseId !== 'main1' && state.turnState.phaseId !== 'main2') {
                        return `'${ability.name}' can only be activated during a main phase (current: '${state.turnState.phaseId}').`;
                    }
                    if (state.fields.stack.length > 0) {
                        return `'${ability.name}' can only be activated while the stack is empty.`;
                    }
                }
                if (ability.loyaltyCost !== undefined) {
                    // One loyalty ability per permanent per turn (CR 606.3) —
                    // a SHARED latch across all of this walker's abilities.
                    if (((source.counters?.['activations_loyalty'] as number | undefined) ?? 0) >= 1) {
                        return `'${source.name}' has already activated a loyalty ability this turn.`;
                    }
                    // A minus cost demands the loyalty to pay it (CR 606.5).
                    if (((source.counters?.loyalty as number | undefined) ?? 0) + ability.loyaltyCost < 0) {
                        return `'${source.name}' has insufficient loyalty (${source.counters?.loyalty ?? 0}) for ${ability.loyaltyCost}.`;
                    }
                }
                if (ability.activationCondition) {
                    const cond = ability.activationCondition(state, source, pid);
                    if (cond !== true) return cond;
                }
                // same CR 601.2g-h payment rule as casting: a plan over the
                // pool + untapped sources suffices (a {T}-cost source can't
                // also be tapped for its own mana — excluded from the plan)
                let abilityCost = foldAbilityCostReduction(state, pid, ability.manaCost ?? '', source);
                // X-cost abilities (Candelabra: "{X}, {T}: Untap X target
                // lands"): resolve the X pips against the announced payload.x
                // — same helper spells use, same non-negative-integer contract.
                // PHYREXIAN pips (Etali's {9}{G/P} transform) resolve here too:
                // payload.payment.phyrexianLife chooses how many to pay as 2 life
                // each. Mirrors the CASTING path (computeCastCost threads the same
                // field through resolveManaCost); the resolved life is charged in
                // execute. No existing ability carries a phyrexian pip, so this is
                // inert unless one is present.
                const abilityX = action.payload?.x as number | undefined;
                const abilityPhyLife = (action.payload?.payment as { phyrexianLife?: number } | undefined)?.phyrexianLife;
                const parsedAbilityCost = parseCost(abilityCost);
                if ((parsedAbilityCost.x ?? 0) > 0 || (parsedAbilityCost.phyrexian?.length ?? 0) > 0) {
                    const resolved = resolveManaCost(abilityCost, {
                        ...(abilityX !== undefined ? { x: abilityX } : {}),
                        ...(abilityPhyLife !== undefined ? { phyrexianLife: abilityPhyLife } : {}),
                    });
                    if (typeof resolved === 'string') return resolved;
                    if (resolved.life > (state.counters.health[pid] ?? 0)) {
                        return `Cannot pay ${resolved.life} life for '${ability.name}' — you have ${state.counters.health[pid] ?? 0}.`;
                    }
                    abilityCost = resolved.mana;
                }
                // Waterbend-style help (tapHelp): each chosen untapped
                // artifact/creature you control taps to pay {1} of generic.
                const helpers = (action.payload?.payment as { tapHelpers?: string[] } | undefined)?.tapHelpers;
                if (ability.tapHelp && Array.isArray(helpers) && helpers.length > 0) {
                    if (new Set(helpers).size !== helpers.length) return 'Duplicate tapHelpers.';
                    for (const id of helpers) {
                        const perm = (state.fields.battlefield[pid] || []).find(c => c.id === id);
                        if (!perm) return `tapHelpers: '${id}' is not a permanent you control.`;
                        if (perm.counters?.tapped) return `tapHelpers: '${perm.name}' is already tapped.`;
                        const t = currentTypes(state, perm);
                        if (!t.includes('artifact') && !isCreatureNow(state, perm)) return `tapHelpers: '${perm.name}' is not an artifact or creature.`;
                    }
                    const generic = parseCost(abilityCost).generic;
                    if (helpers.length > generic) return `tapHelpers: more helpers (${helpers.length}) than generic cost ({${generic}}).`;
                    abilityCost = reduceGeneric(abilityCost, helpers.length);
                }
                // anyColorForAbilities: spend mana as any color for an ability of a
                // matching permanent you control (colored pips → generic; pay-equiv).
                if (spendAnyColorForAbility(state, pid, source)) abilityCost = spendAsAnyColor(abilityCost);
                if (planManaPayment(state, pid, abilityCost, ability.tapCost ? { excludeSourceId: sourceId } : {}) === null) {
                    return `Cannot pay '${ability.name}' cost '${abilityCost}' — not enough mana (floating + untapped sources).`;
                }
                // Non-mana activation costs ("Sacrifice a land:", Zuran Orb)
                // validate through MTG_PAYMENT_KINDS, same as casting.
                const abilityPayment = (action.payload?.payment ?? {}) as Record<string, unknown>;
                for (const [k, params] of Object.entries(ability.costComponents ?? {})) {
                    const kind = MTG_PAYMENT_KINDS[k];
                    if (!kind) return `Unknown payment kind '${k}'.`;
                    const withSource = (k === 'removeSourceCounter' || k === 'sacrifice' || k === 'tapCreatures')
                        ? { ...(params as object), sourceId } : params;
                    const r = kind.validate(state, pid, withSource, abilityPayment[k], {});
                    if (r !== true) return r;
                }
                if (ability.validateTargets) {
                    const targets = action.payload?.targets;
                    if (!Array.isArray(targets) || targets.some(t => typeof t !== 'string')) {
                        return `'${ability.name}' requires targets (string[]).`;
                    }
                    const result = ability.validateTargets(state, targets as string[], pid, { id: sourceId, sourceId });
                    if (result !== true) return result;
                    // X-bound target count (Candelabra): exactly X targets. The
                    // count lives here (activation-only), NOT in validateTargets
                    // — resolution re-validation has no x and must fizzle on
                    // per-target illegality, not on count.
                    if (ability.xTargets && (targets as string[]).length !== (abilityX ?? -1)) {
                        return `'${ability.name}' must target exactly X (${abilityX ?? 0}) — got ${(targets as string[]).length}.`;
                    }
                    const srcColors = cardColors(sourceBehavior);
                    const restricted = targetingRestrictionError(state, targets as string[], pid, srcColors);
                    if (restricted) return restricted;
                }
                return true;
            },
            execute: (state, action) => {
                const pid = action.playerId!;
                const sourceId = action.payload!.sourceId as string;
                const abilityKey = action.payload!.abilityKey as string;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, sourceId)!;
                // Graft: resolve against the DONOR template when borrowed.
                const grantedFrom = action.payload?.grantedFrom as string | undefined;
                const abilityOwner = grantedFrom ?? (loc.entity as MtgCardInstance).entityId;
                const templateId = abilityTemplateId(abilityOwner, abilityKey);
                const ability = getMtgDsl().cards![templateId]!;
                const pool = state.counters.floating_mana[pid] ?? '';
                let abilityCost = foldAbilityCostReduction(state, pid, ability.manaCost ?? '', loc.entity as MtgCardInstance);
                // X + phyrexian resolution — mirrors the guard (pure inputs → same
                // cost/life). phyrexianLifeOwed is the life charged below (0 unless
                // a phyrexian pip was paid via life).
                const phyLifeExec = (action.payload?.payment as { phyrexianLife?: number } | undefined)?.phyrexianLife;
                let phyrexianLifeOwed = 0;
                const parsedExecCost = parseCost(abilityCost);
                if ((parsedExecCost.x ?? 0) > 0 || (parsedExecCost.phyrexian?.length ?? 0) > 0) {
                    const resolved = resolveManaCost(abilityCost, {
                        ...(action.payload!.x !== undefined ? { x: action.payload!.x as number } : {}),
                        ...(phyLifeExec !== undefined ? { phyrexianLife: phyLifeExec } : {}),
                    }) as { mana: string; life: number };
                    abilityCost = resolved.mana;
                    phyrexianLifeOwed = resolved.life;
                }
                const helpers2 = (action.payload?.payment as { tapHelpers?: string[] } | undefined)?.tapHelpers;
                const helperTaps: GameAction[] = [];
                if (ability.tapHelp && Array.isArray(helpers2) && helpers2.length > 0) {
                    abilityCost = reduceGeneric(abilityCost, helpers2.length);
                    for (const id of helpers2) {
                        helperTaps.push(modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true }));
                    }
                }
                // anyColorForAbilities: spend as any color for a matching ability.
                if (spendAnyColorForAbility(state, pid, loc.entity as MtgCardInstance)) abilityCost = spendAsAnyColor(abilityCost);
                const plan = planManaPayment(state, pid, abilityCost, ability.tapCost ? { excludeSourceId: sourceId } : {})!;
                let effectivePool = pool;
                const tapActions: GameAction[] = [];
                for (const tap of plan.taps) {
                    tapActions.push(modifyEntityCounter({ entityId: tap.permanentId, counterKey: 'tapped', operation: 'set', value: true }));
                    effectivePool += tap.produces;
                }
                const remaining = payMana(effectivePool, abilityCost)!;
                const targets = (action.payload!.targets as string[] | undefined) ?? [];

                const actions: GameAction[] = [
                    ...helperTaps,
                    ...tapActions,
                    // Activating an ability is an action: passes reset (CR 116.4).
                    modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
                    modifyCounter({ counterId: 'floating_mana', playerId: pid, operation: 'set', value: remaining }),
                ];
                // Phyrexian life (CR 118.9 via 601.2h): paid at activation.
                if (phyrexianLifeOwed > 0) {
                    actions.push(modifyCounter({ counterId: 'health', playerId: pid, operation: 'add', value: -phyrexianLifeOwed }));
                }
                if (ability.tapCost) {
                    actions.push(modifyEntityCounter({ entityId: sourceId, counterKey: 'tapped', operation: 'set', value: true }));
                }
                if (ability.sacrificeSourceCost) {
                    // "Sacrifice ~:" — the source is gone before the ability
                    // hits the stack (a fetchland cracks immediately). A
                    // sacrificed CREATURE routes through CREATURE_DIED so its
                    // dies-triggers fire (Haywire Mite's lifegain); noncreature
                    // sources (fetchlands, Map) take the plain move.
                    const src = loc.entity as MtgCardInstance;
                    const owner = (src.owner as string | undefined) ?? pid;
                    actions.push(isCreatureNow(state, src)
                        ? { type: 'CREATURE_DIED', payload: { entityId: sourceId, toZone: 'graveyard', controllerId: owner, permanentType: 'creature' } }
                        : moveEntity({ entityId: sourceId, toField: 'graveyard', toPlayerId: owner }));
                }
                if (ability.returnSourceToHandCost) {
                    // "Return ~ to its owner's hand:" — likewise a COST, paid
                    // at activation (Recurring Nightmare: countering the
                    // ability does not undo the bounce, CR 601.2h).
                    const src = loc.entity as MtgCardInstance;
                    actions.push(moveEntity({ entityId: sourceId, toField: 'hand', toPlayerId: (src.owner as string | undefined) ?? pid }));
                }
                if (ability.exileSourceFromGraveyard) {
                    // "Exile this card from your graveyard:" — the graveyard
                    // self-exile cost of eternalize / Seasoned Pyromancer's
                    // token ability. Paid at activation; the ability's own
                    // resolution reads the exiled card if it needs its copiable
                    // values (eternalize's token copy).
                    const src = loc.entity as MtgCardInstance;
                    actions.push(moveEntity({ entityId: sourceId, toField: 'exile', toPlayerId: (src.owner as string | undefined) ?? pid }));
                }
                if (ability.oncePerTurn) {
                    actions.push(modifyEntityCounter({ entityId: sourceId, counterKey: `activations_${abilityKey}`, operation: 'add', value: 1 }));
                }
                if (ability.exhaust) {
                    actions.push(modifyEntityCounter({ entityId: sourceId, counterKey: `exhausted_${abilityKey}`, operation: 'set', value: true }));
                }
                if (ability.loyaltyCost !== undefined) {
                    // Loyalty is paid at ACTIVATION (CR 601.2h via 602.2b), not
                    // resolution — countering the ability doesn't refund it.
                    actions.push(modifyEntityCounter({ entityId: sourceId, counterKey: 'loyalty', operation: 'add', value: ability.loyaltyCost }));
                    actions.push(modifyEntityCounter({ entityId: sourceId, counterKey: 'activations_loyalty', operation: 'add', value: 1 }));
                }
                // Non-mana cost components are paid at activation too — before
                // the ability hits the stack (MTG_PAYMENT_KINDS, guard-validated).
                const abilityPayment = (action.payload!.payment ?? {}) as Record<string, unknown>;
                for (const [k, params] of Object.entries(ability.costComponents ?? {})) {
                    const withSource = (k === 'removeSourceCounter' || k === 'sacrifice' || k === 'tapCreatures')
                        ? { ...(params as object), sourceId } : params;
                    actions.push(...MTG_PAYMENT_KINDS[k]!.pay(state, pid, withSource, abilityPayment[k]));
                }
                // The announced X rides the minted ability (Lair of the Hydra's
                // X/X animate reads counters.x at resolution).
                actions.push(...mintAbilityOnStack(state, templateId, sourceId, pid, targets, sourceId,
                    action.payload!.x !== undefined ? { x: action.payload!.x as number } : {}));
                // The minted ability's deterministic id (same seq read).
                const abilitySeq = state.counters.entity_seq as number;
                const abilityId = `ability_${templateId}_${abilitySeq}_${sourceId}`;
                // Sacrifice-payment provenance (Broadside Bombardiers' "2 plus
                // the sacrificed permanent's mana value"): the summed MV of
                // the cost's sacrifices, stamped on the minted ability —
                // resolution can't recover it from the graveyard.
                const sacked = (abilityPayment.sacrifice as string[] | undefined) ?? [];
                if (sacked.length > 0) {
                    const mv = sacked.reduce((n, id) => {
                        const perm = (state.fields.battlefield[pid] || []).find(c => c.id === id);
                        return n + (perm ? manaValue(getCardBehavior(getMtgDsl(), perm)) : 0);
                    }, 0);
                    actions.push(modifyEntityCounter({ entityId: abilityId, counterKey: 'sacrificedMv', operation: 'set', value: mv }));
                }
                actions.push(...wardChallenges(state, pid, targets, abilityId, 'ability'));
                return actions;
            },
        },

        /**
         * SUBMIT_CHOICE — resume an interrupted resolution: the pending choice's
         * chooser supplies the answer, the choice's resolveChoice (the reified
         * continuation) turns it into the rest of the effect, and the choice
         * entity ceases to exist.
         *
         * THE CRITERION — when is a decision a pending choice at all? A decision
         * rides the INITIATING action's payload whenever it can be front-loaded:
         * targets, modes, X values are all chosen at CAST_SPELL/ACTIVATE_ABILITY
         * time and persisted as instance counters. A pending choice exists ONLY
         * when the decision cannot be known at initiation time — because it
         * belongs to a DIFFERENT player (Spell Stutter's "unless its controller
         * pays"), or because it depends on information revealed mid-resolution
         * (Opt's scry). This is GENERATE_RANDOM's shape with a human as the value
         * source: both wrap a continuation around a value dispatch can't compute
         * itself. Randomness is synchronous (seed+nonce), so its continuation
         * (`then`) stays inside one dispatch; a player's decision is
         * asynchronous, so the continuation is reified into state and resumed by
         * this action — a new root, like any player action.
         */
        /** The shared answer action (see shared.ts createSubmitChoiceAction):
         *  chooser-gated, validated by the choice template's hooks. */
        SUBMIT_CHOICE: createSubmitChoiceAction(getMtgDsl),

        /**
         * DRAW_CARD — move the top card of a player's library to their hand.
         * Internal-only (enqueued by the draw step and card effects). Drawing
         * from an empty library latches `decked`; the next SBA sweep makes
         * that player lose (CR 120.3 / 704.5c) — a latch rather than an
         * immediate loss because losing is the SBA's business, same as life.
         */
        DRAW_CARD: {
            id: 'DRAW_CARD',
            guard: internalOnly,
            execute: (state, action) => {
                const { playerId } = action.payload as { playerId: string };
                // "Draw N" chains (payload.count) — sibling draws would all read
                // the same top card (the simultaneity law, spec §4.1).
                const count = (action.payload!.count as number | undefined) ?? 1;
                const actions = drawTopCard(state, playerId, {
                    // "If you would draw a card while your library has no
                    // cards in it, you win the game instead" (Jace WoM) —
                    // a printed static scanned from the drawer's battlefield
                    // (abilitiesLost-gated), replacing the decked loss latch.
                    onEmpty: (pid) => {
                        const winsInstead = (state.fields.battlefield[pid] || []).some(c =>
                            c.counters?.abilitiesLost !== true && getCardBehavior(getMtgDsl(), c).winOnEmptyDraw === true);
                        return winsInstead
                            ? [modifyCounter({ counterId: 'winner', operation: 'set', value: pid }),
                               modifyCounter({ counterId: 'game_over', operation: 'set', value: true })]
                            : [modifyCounter({ counterId: 'decked', playerId: pid, operation: 'set', value: true })];
                    },
                });
                if ((state.fields.deck[playerId] || []).length > 0) {
                    // A real draw: count it, and emit the semantic CARD_DRAWN
                    // event carrying the draw's ORDINAL this turn — computed
                    // at THIS action's execution, so chained draws in one
                    // batch get 1, 2, 3… exactly (a settle-time counter read
                    // cannot distinguish "the second draw" from "a batch that
                    // ended at two": the simultaneity law).
                    const ordinal = ((state.counters.cards_drawn_this_turn[playerId] as number | undefined) ?? 0) + 1;
                    actions.push(modifyCounter({ counterId: 'cards_drawn_this_turn', playerId, operation: 'add', value: 1 }));
                    actions.push({ type: 'CARD_DRAWN', payload: { playerId, ordinal } });
                    // Miracle (CR 702.94): the FIRST card drawn this turn, if it
                    // has a miracle cost, may be revealed. If it is, a triggered ability
                    // goes on the stack to cast it.
                    const drawn = (state.fields.deck[playerId] || [])[0];
                    if (ordinal === 1 && drawn && getCardBehavior(getMtgDsl(), drawn).miracle === true) {
                        actions.push(...postChoice(state, 'miracle_reveal', playerId, { source: drawn.id }, drawn.id));
                    }
                }
                // The chain continuation is marked `continuation` so per-DRAW-
                // EVENT replacements (Quantum Riddler's "draw that many plus one")
                // fire only on the fresh head, not on each internal single draw.
                if (count > 1) actions.push({ type: 'DRAW_CARD', payload: { playerId, count: count - 1, continuation: true } });
                return actions;
            },
        },

        /**
         * DISCARD_CARD — the semantic "a card was discarded" event: hand →
         * its owner's graveyard. A distinct action (rather than a bare
         * MOVE_ENTITY at the call site) for the same reason as SPELL_COUNTERED:
         * the delta reads "discarded", clients animate it, and future
         * "whenever a player discards" triggers have their executed event.
         * Fizzles silently if the card already left the hand. Internal-only —
         * enqueued by the cleanup discard choice (and future discard effects).
         */
        /**
         * PERMANENT_ENTERED — semantic marker: a permanent finished entering
         * the battlefield (emitted by enterBattlefield, THE chokepoint). ETB
         * triggers key on it. No effect of its own.
         */
        PERMANENT_ENTERED: {
            id: 'PERMANENT_ENTERED',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * BECAME_TAPPED — semantic marker: a battlefield permanent transitioned
         * from untapped to tapped (synthesized once at the tap chokepoint in
         * replaceAction). "Whenever ~ becomes tapped" triggers key on it
         * (Magda). No effect of its own.
         */
        BECAME_TAPPED: {
            id: 'BECAME_TAPPED',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * END_THE_TURN — CR 728 (Ultima), THE end-the-turn chokepoint: exile
         * every spell and ability on the stack except `payload.exceptId`
         * (real cards to exile, minted objects cease), then raise
         * `end_turn_requested` — every step's shouldAdvance fast-forwards to
         * CLEANUP, whose onEnter resets it (the state law's central reset).
         * Card code emits this action; only this execute sets the counter.
         */
        END_THE_TURN: {
            id: 'END_THE_TURN',
            guard: internalOnly,
            execute: (state, action) => {
                const exceptId = action.payload?.exceptId as string | undefined;
                const actions: GameAction[] = [];
                for (const obj of state.fields.stack) {
                    if (obj.id === exceptId) continue;
                    if (cardKind(getMtgDsl().cards![(obj as MtgCardInstance).entityId]!) === 'card' && obj.isToken !== true) {
                        actions.push(moveEntity({ entityId: obj.id, toField: 'exile', toPlayerId: ((obj as MtgCardInstance).owner as string | undefined) ?? (obj.counters?.controller as string) }));
                    } else {
                        actions.push(removeEntity({ entityId: obj.id }));
                    }
                }
                actions.push(modifyCounter({ counterId: 'end_turn_requested', operation: 'set', value: true }));
                return actions;
            },
        },

        /**
         * LIFE_GAINED — semantic marker: a player actually gained life
         * (synthesized once at the gainLife chokepoint in utils.ts, AFTER the
         * can't-gain-life gates, so a prevented gain never fires it).
         * "Whenever you gain life" triggers key on it (Dellian Fel's emblem).
         * Payload: { playerId, amount }. No effect of its own.
         */
        LIFE_GAINED: {
            id: 'LIFE_GAINED',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * STACK_FIZZLED — semantic marker: the top of the stack was removed by
         * the CR 608.2b resolution-time legality re-check WITHOUT resolving
         * (all its targets illegal — shroud/hexproof/protection/left the
         * battlefield). Payload names the object, its controller, the stamped
         * targets, and a human-readable reason; the client's log renders it so
         * a fizzle is never silent. No effect of its own.
         */
        STACK_FIZZLED: {
            id: 'STACK_FIZZLED',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * ABILITY_TARGETED — semantic marker: a triggered ability on the stack
         * had its targets chosen (the targeted-trigger pattern — minted with
         * `targetsPending`, stamped by stampTriggerTargets). "Becomes the
         * target" triggers (Leovold) observe it alongside CAST_SPELL and
         * ACTIVATE_ABILITY. No effect of its own.
         */
        ABILITY_TARGETED: {
            id: 'ABILITY_TARGETED',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * LEFT_BATTLEFIELD — semantic marker emitted by replaceAction's
         * zone-leave interception for EVERY move off the battlefield (deaths
         * included, via CREATURE_DIED's internal move). Bumps the revolt
         * counter; Titania-style triggers key on the payload
         * ({entityId, fromPlayerId, toField, templateId}).
         */
        LEFT_BATTLEFIELD: {
            id: 'LEFT_BATTLEFIELD',
            guard: internalOnly,
            execute: (state, action) => {
                const from = action.payload?.fromPlayerId as string | undefined;
                return from ? [modifyCounter({ counterId: 'permanents_left_this_turn', playerId: from, operation: 'add', value: 1 })] : [];
            },
        },

        /**
         * MONARCH_CHANGED — semantic marker: the crown moved (becomeMonarch).
         * Palace Jailer's release rides it. No effect of its own.
         */
        MONARCH_CHANGED: {
            id: 'MONARCH_CHANGED',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * CARD_PUT_INTO_GRAVEYARD — semantic marker: a card entered a graveyard
         * from anywhere (CR-style "put into a graveyard"). Emitted as a sibling
         * of EVERY graveyard-bound MOVE_ENTITY by replaceAction's `gt`
         * chokepoint (deaths, discards, mills, countered spells, resolution
         * terminals all funnel through that one move), so "whenever a card is
         * put into a graveyard from anywhere" triggers (Moonshadow) observe one
         * unified event instead of enumerating every originating path. Payload:
         * {entityId, toPlayerId (whose graveyard), templateId, fromField}. Fires
         * AFTER the move, so the card is already in the graveyard. No effect of
         * its own.
         */
        CARD_PUT_INTO_GRAVEYARD: {
            id: 'CARD_PUT_INTO_GRAVEYARD',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * CARD_PUT_INTO_LIBRARY — semantic marker: a card entered a library from
         * another zone (the library twin of CARD_PUT_INTO_GRAVEYARD), emitted per
         * library-bound MOVE_ENTITY by replaceAction's `li` chokepoint. "Whenever
         * one or more cards are put into a library from anywhere" triggers (Wan
         * Shi Tong, All-Knowing) observe it with `coalesceBatch`, so a multi-card
         * put fires once. Payload: {entityId, toPlayerId, templateId, fromField}.
         * No effect of its own.
         */
        CARD_PUT_INTO_LIBRARY: {
            id: 'CARD_PUT_INTO_LIBRARY',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * CARD_PUT_INTO_EXILE — semantic marker: a card entered exile from
         * another zone (the exile twin of the graveyard/library markers),
         * emitted per exile-bound MOVE_ENTITY by replaceAction's `xe`
         * chokepoint. "Whenever one or more cards are put into exile from your
         * library and/or graveyard" triggers (Laelia) observe it with
         * `coalesceBatch`. Payload: {entityId, toPlayerId, templateId,
         * fromField, fromPlayerId (the SOURCE zone's owner)}. No effect of its
         * own.
         */
        CARD_PUT_INTO_EXILE: {
            id: 'CARD_PUT_INTO_EXILE',
            guard: internalOnly,
            execute: () => [],
            // Exile arrivals can be SECRET (foretell exiles face-down from the
            // hidden hand): the FACT of an exile is public — the trigger layer
            // needs it — but the identifying bits must not leak to a viewer who
            // can't see the card (the leak-property test caught the unredacted
            // first version of this marker within hours of it landing).
            redactDelta: (action, canSee) => {
                const entityId = action.payload?.entityId as string | undefined;
                if (!entityId || canSee(entityId)) return action;
                return { ...action, payload: { ...action.payload, entityId: '', templateId: undefined } };
            },
        },

        /**
         * COUNTERS_PLACED — semantic marker: one or more +1/+1 counters were
         * put on an entity (a positive plus1 ADD; the amount is the value
         * actually applied, post-replacements). Emitted by replaceAction's
         * `cp` chokepoint so "whenever one or more +1/+1 counters are put on
         * this creature" triggers (Emperor of Bones) observe one unified event
         * with `coalesceBatch`. Payload: {entityId, counterKey, amount}. No
         * effect of its own.
         */
        COUNTERS_PLACED: {
            id: 'COUNTERS_PLACED',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * LIBRARY_SEARCHED — semantic marker: a player searched their library
         * (CR 701.19). Emitted once by postLibrarySearch (THE search chokepoint —
         * fetchlands, tutors), payload {playerId: the searcher}. "Whenever an
         * opponent searches their library" triggers (Wan Shi Tong, Librarian)
         * observe it. No effect of its own.
         */
        LIBRARY_SEARCHED: {
            id: 'LIBRARY_SEARCHED',
            guard: internalOnly,
            execute: () => [],
        },

        /** DISCARD_AT_RANDOM — GENERATE_RANDOM continuation (Hymn to
         *  Tourach): `_random` (two draws over the ORIGINAL hand size) picks
         *  distinct cards; ids resolve against one snapshot, then discard. */
        DISCARD_AT_RANDOM: {
            id: 'DISCARD_AT_RANDOM',
            guard: internalOnly,
            execute: (state, action) => {
                // `causer` (the forcing effect's controller — Hymn/Mind Twist)
                // rides through so each emitted discard carries opponent-forced
                // provenance for Tamiyo's no_forced_discard_sac replacement.
                const p = action.payload as { playerId: string; causer?: string; _random?: number | number[] };
                const rolls = Array.isArray(p._random) ? p._random : [p._random ?? 0];
                const hand = [...(state.fields.hand[p.playerId] || [])];
                const picked: string[] = [];
                for (const r of rolls) {
                    if (hand.length === 0) break;
                    const i = r % hand.length;
                    picked.push(hand[i]!.id);
                    hand.splice(i, 1);
                }
                return picked.map(cardId => ({ type: 'DISCARD_CARD', payload: { playerId: p.playerId, cardId, ...(p.causer !== undefined ? { causedBy: p.causer } : {}) } }) as GameAction);
            },
        },

        /** IMPULSE_RANDOM_GRAVEYARD — exile a seeded-random card from a player's
         *  graveyard and stamp the impulse permission so they may play it this
         *  turn (Tersa Lightshatter). The roll rides `_random` (generateRandom). */
        IMPULSE_RANDOM_GRAVEYARD: {
            id: 'IMPULSE_RANDOM_GRAVEYARD',
            guard: internalOnly,
            execute: (state, action) => {
                const p = action.payload as { playerId: string; _random?: number };
                const gy = state.fields.graveyard[p.playerId] || [];
                if (gy.length === 0) return [];
                const card = gy[(p._random ?? 0) % gy.length]!;
                return [
                    modifyEntityCounter({ entityId: card.id, counterKey: 'impulsePlayableBy', operation: 'set', value: p.playerId }),
                    modifyEntityCounter({ entityId: card.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                    moveEntity({ entityId: card.id, toField: 'exile', toPlayerId: p.playerId }),
                ];
            },
        },

        /** IMPULSE_TOP_OF_LIBRARY — exile the TOP card of a player's library and
         *  stamp the impulse permission (Urza, Lord High Artificer's {5}). Reads
         *  the deck at EXECUTE time, so when emitted AFTER a shuffleField in the
         *  same resolution it exiles the POST-shuffle top (FIFO sequencing, like
         *  the mulligan's shuffle→draw). `free` also grants the {0} cast method
         *  ("without paying its mana cost"). */
        IMPULSE_TOP_OF_LIBRARY: {
            id: 'IMPULSE_TOP_OF_LIBRARY',
            guard: internalOnly,
            execute: (state, action) => {
                const p = action.payload as { playerId: string; free?: boolean };
                const deck = state.fields.deck[p.playerId] || [];
                if (deck.length === 0) return [];
                const card = deck[0]!;
                return [
                    modifyEntityCounter({ entityId: card.id, counterKey: 'impulsePlayableBy', operation: 'set', value: p.playerId }),
                    modifyEntityCounter({ entityId: card.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                    ...(p.free ? [
                        modifyEntityCounter({ entityId: card.id, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                        modifyEntityCounter({ entityId: card.id, counterKey: 'grantedCastMethod', operation: 'set', value: 'granted' }),
                        modifyEntityCounter({ entityId: card.id, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                    ] : []),
                    moveEntity({ entityId: card.id, toField: 'exile', toPlayerId: p.playerId }),
                ];
            },
        },

        /** CARD_CONTINUATION — the generic GENERATE_RANDOM continuation
         *  trampoline. `GENERATE_RANDOM.then` dispatches its follow-up by ACTION
         *  TYPE through the engine queue, so every roll follow-up must be a
         *  REGISTERED action type. Rather than push a card-specific continuation
         *  into this CORE registry per card (the old CRABOMINATION_EXILE
         *  anti-pattern), a card names THIS action as its `then` and stashes
         *  `{templateId, key, ...params}`; execute looks the card def up and
         *  invokes its `continuations[key]`, so the roll follow-up lives ON the
         *  card. The engine-injected roll rides through on `payload._random`.
         *  A missing templateId (getBehaviorByTemplateId) or key is a bug →
         *  throw loudly (the engine's unknown-action policy). Build the `then`
         *  with `cardContinuation` (utils.ts). New roll-follow-up clients go in
         *  a card's `continuations`, NEVER a new registry action. */
        CARD_CONTINUATION: {
            id: 'CARD_CONTINUATION',
            guard: internalOnly,
            execute: (state, action) => {
                const p = action.payload as { templateId: string; key: string };
                const def = getBehaviorByTemplateId(getMtgDsl(), p.templateId);
                const cont = def.continuations?.[p.key];
                if (!cont) {
                    throw new Error(`CARD_CONTINUATION: card '${p.templateId}' has no continuation '${p.key}'`);
                }
                return cont(state, action);
            },
        },

        /** COMBAT_BEGAN — semantic phase event ("at the beginning of combat
         *  on your turn": Luminarch Aspirant). */
        COMBAT_BEGAN: {
            id: 'COMBAT_BEGAN',
            guard: internalOnly,
            execute: () => [],
        },

        /** MAIN2_BEGAN — semantic phase event: with MAIN1_BEGAN it covers
         *  "at the beginning of your next main phase" (Mana Drain). */
        MAIN2_BEGAN: {
            id: 'MAIN2_BEGAN',
            guard: internalOnly,
            execute: () => [],
        },

        /** DRAW_STEP_BEGAN — semantic phase event ("at the beginning of your
         *  draw step": Mana Vault's burn). Emitted by draw.onEnter. */
        DRAW_STEP_BEGAN: {
            id: 'DRAW_STEP_BEGAN',
            guard: internalOnly,
            execute: () => [],
        },


        /**
         * COIN_FLIP_DAMAGE — GENERATE_RANDOM continuation (Mana Crypt): the
         * injected `_random` (0|1) decides; 0 = the flip is lost and the
         * source deals `amount` to the player. Reusable by any lose-a-flip
         * damage rider.
         */
        COIN_FLIP_DAMAGE: {
            id: 'COIN_FLIP_DAMAGE',
            guard: internalOnly,
            execute: (_state, action) => {
                const p = action.payload as { playerId: string; amount: number; sourceId?: string; _random?: number };
                if (p._random !== 0) return [];
                return [{ type: 'DAMAGE_TARGET', payload: { targetId: p.playerId, amount: p.amount, ...(p.sourceId ? { sourceId: p.sourceId } : {}) } }];
            },
        },

        /** TRANSFORMED — semantic marker: a double-faced permanent changed
         *  face (emitted by transformTo/exileAndReturnTransformed). */
        TRANSFORMED: {
            id: 'TRANSFORMED',
            guard: internalOnly,
            execute: () => [],
        },

        /** UPKEEP_BEGAN — semantic phase marker; upkeep triggers key on it. */
        UPKEEP_BEGAN: {
            id: 'UPKEEP_BEGAN',
            guard: internalOnly,
            execute: () => [],
        },

        /** MAIN1_BEGAN — semantic phase marker; sagas add lore on it. */
        MAIN1_BEGAN: {
            id: 'MAIN1_BEGAN',
            guard: internalOnly,
            execute: () => [],
        },

        /** END_STEP_BEGAN — semantic phase marker emitted by the end step's
         *  onEnter; "at the beginning of the end step" triggers key on it. */
        END_STEP_BEGAN: {
            id: 'END_STEP_BEGAN',
            guard: internalOnly,
            execute: () => [],
        },

        DISCARD_CARD: {
            id: 'DISCARD_CARD',
            guard: internalOnly,
            execute: (state, action) => {
                const { playerId, cardId } = action.payload as { playerId: string; cardId: string };
                const card = (state.fields.hand[playerId] || []).find(c => c.id === cardId);
                if (!card) return [];
                return [moveEntity({ entityId: cardId, toField: 'graveyard', toPlayerId: playerId })];
            },
        },

        /**
         * CARD_DRAWN — semantic marker: a card was actually drawn (the Nth
         * this turn, via payload.ordinal). Emitted by DRAW_CARD at execution;
         * exists for "whenever a player draws their Nth card" triggers, which
         * a settle-time counter read cannot express exactly. No effect of its
         * own. Internal-only.
         */
        CARD_DRAWN: {
            id: 'CARD_DRAWN',
            guard: internalOnly,
            execute: () => [],
        },

        /**
         * SPELL_CAST — the semantic "a spell was cast" event (CR 601), distinct
         * from the CAST_SPELL *action* (which is one way to INITIATE a cast: a
         * card played from a zone). Emitted by every path that casts a spell —
         * CAST_SPELL (hand/exile/graveyard, incl. flashback/madness/impulse/
         * adventure window casts, which all route through it) AND
         * CAST_PREPARED_SPELL (a prepared permanent casting a COPY). "Whenever
         * you cast a (noncreature/artifact) spell" triggers — prowess, storm-
         * adjacent, artifact-cast, surveil — watch THIS, so a cast copy fires
         * them just like a card cast from hand. (Storm/replicate COPIES are put
         * on the stack, not cast — they deliberately do not emit it.) Carries
         * the same {playerId, cardId, targets} the watchers read off CAST_SPELL.
         * No effect of its own. Internal-only.
         */
        SPELL_CAST: {
            id: 'SPELL_CAST',
            guard: internalOnly,
            execute: () => [],
        },

        // DAMAGE_TARGET (the replaceable *request* — prevention/Divine-Shield seam)
        // and DAMAGE_DEALT (the confirmed *hit* triggers observe) come from the shared
        // factory; only how a hit LANDS is MTG-specific (applyMtgDamage below). Both
        // RELATIVE writes, so batched hits stack per the simultaneity law.
        ...createDamageActions<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(applyMtgDamage),

        /**
         * CREATURE_DIED — the semantic death event (enqueued by the SBA sweep,
         * replacing its former bare MOVE_ENTITY): moves the creature to its
         * destination (graveyard, or exile for the exileOnDeath rider) and
         * then invokes the card's `handleDeath` with the PRE-move state —
         * last-known information, so Heartfire Hero deals the power it died
         * with. Fizzles silently if the creature already left the battlefield
         * (raced by an earlier death in the same batch). Internal-only.
         */
        CREATURE_DIED: {
            id: 'CREATURE_DIED',
            guard: internalOnly,
            execute: (state, action) => {
                const { entityId, toZone, controllerId } = action.payload as { entityId: string; toZone: keyof MtgFields & string; controllerId: string };
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, entityId);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const behavior = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                // CR 400.3 / 404.2: a card ALWAYS goes to its OWNER's zone, even when
                // it died under another player's control (Dack Fayden theft, Control
                // Magic, Threaten). `controllerId` stays on the event so "whenever a
                // creature YOU control dies" triggers still read the right controller;
                // only the destination zone is owner-based. (destroyPermanent's
                // non-creature branch already does this — this closes the creature/
                // planeswalker gap.)
                const owner = ((loc.entity as MtgCardInstance).owner as string | undefined) ?? controllerId;
                return [
                    moveEntity({ entityId, toField: toZone, toPlayerId: owner }),
                    ...(behavior.handleDeath?.(state, loc.entity as MtgCardInstance) ?? []),
                ];
            },
        },
};
