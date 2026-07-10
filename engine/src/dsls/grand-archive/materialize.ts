import { GameState, GameAction, GameActionDefinition, RANDOM_RESULT_KEY } from '../../engine/types.js';
import {
    modifyEntityCounter, generateRandom, removeEffect, addEffect, getBehaviorByTemplateId,
    getCardBehavior, internalOnly,
} from '../../engine/index.js';
import { modifyCounter, moveEntity } from './writes.js';
import { haltedError } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';
import { printedMemoryCost, validateMemoryPayment, validateLevelUp, championOf, registerEntityEffects, championElements } from './utils.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;
type GAAction = GameActionDefinition<GACounters, GAFields, GACardDef, GAEntityDef>;

// ─── Materialize (materialize phase; 1/turn) ────────────────────────────────────
//
// The turn player materializes ONE card (regalia or champion) from their material
// deck onto the field during the Materialize phase, paying its MEMORY cost. Memory
// cost is paid by banishing N cards from memory AT RANDOM (verified CR), modeled as
// a GENERATE_RANDOM continuation: pick one random index, banish that card, recurse
// on the (now smaller) memory until N are gone, then place the card. We deliberately
// do NOT shuffle-and-pop — that would reorder the owner's own visible memory in the
// UI; picking indices leaves the survivors in place. Floating-Memory substitution
// (chosen graveyard cards) is paid up front, before the random banishes. Champions
// materialize as a level-up: the next-level champion replaces the current one
// carrying its damage/enlighten/rested, and the passed-level champion moves to the
// lineage stack.

/** The placement half of materialize (run AFTER payment): put the card on the
 *  field (regalia) or level up (champion), carrying the old champion's state.
 *  Reads current state; the materialized card and any banished memory cards are
 *  disjoint, so this composes safely after the payment moves. */
/** Re-anchor FOREIGN, instance-anchored effects from a levelled-away champion onto
 *  the new champion instance. A champion levels by being REPLACED by a higher-level
 *  instance, so effects other cards hung on the old instance id (a delayed trigger,
 *  a temp buff — `sourceInstanceId`/`targetId === oldId`) would otherwise dangle in
 *  `lineage` and be swept. Skipped: the old champion's OWN declared effects (re-added
 *  fresh by registerEntityEffects), and `inherited` abilities (which intentionally
 *  keep firing from lineage — Rai, Archmage). Auras that match the champion
 *  dynamically (no fixed targetId) are unaffected and need no re-anchoring. */
function reanchorChampionEffects(state: GAState, oldId: string, oldTemplateId: string, newId: string): GameAction[] {
    const dsl = getGrandArchiveDsl();
    const actions: GameAction[] = [];
    for (const eff of state.effects ?? []) {
        if (eff.sourceInstanceId !== oldId && eff.targetId !== oldId) continue; // not instance-anchored here
        if (eff.sourceTemplateId === oldTemplateId) continue;                   // the old champ's own — re-registered fresh
        const behavior = getBehaviorByTemplateId(dsl, eff.sourceTemplateId);
        const logic = eff.kind === 'modifier' ? behavior.modifiers?.[eff.key] : behavior.triggers?.[eff.key];
        if ((logic as { inherited?: boolean } | undefined)?.inherited === true) continue; // lives on in lineage by design
        actions.push(removeEffect({ instanceId: eff.instanceId }));
        actions.push(addEffect({ effect: {
            ...eff,
            sourceInstanceId: eff.sourceInstanceId === oldId ? newId : eff.sourceInstanceId,
            ...(eff.targetId === oldId ? { targetId: newId } : {}),
        } }));
    }
    return actions;
}

export function materializeCardActions(state: GAState, actor: string, cardId: string): GameAction[] {
    const dsl = getGrandArchiveDsl();
    // The card is normally in the material deck; Spirit Blade: Ascension can also put
    // one onto the field from banishment. Look in both (moveEntity is zone-agnostic).
    const card = (state.fields.material_deck[actor] ?? []).find(c => c.id === cardId)
        ?? (state.fields.banish[actor] ?? []).find(c => c.id === cardId);
    if (!card) return []; // raced away — nothing to place (defensive).
    const behavior = getCardBehavior(dsl, card);

    if (behavior.type === 'champion') {
        // Leveling: carry the current champion's damage/enlighten/rested onto the
        // new level, then tuck the old champion under it in the lineage stack.
        const current = championOf(state, actor);
        const carry = {
            damage: (current?.counters?.damage as number | undefined) ?? 0,
            enlighten: (current?.counters?.enlighten as number | undefined) ?? 0,
            rested: (current?.counters?.rested as boolean | undefined) ?? false,
        };
        const actions: GameAction[] = [];
        if (current) actions.push(moveEntity({ entityId: current.id, toField: 'lineage', toPlayerId: actor }));
        actions.push(moveEntity({ entityId: cardId, toField: 'field', toPlayerId: actor }));
        actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'damage', operation: 'set', value: carry.damage }));
        actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'enlighten', operation: 'set', value: carry.enlighten }));
        actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'rested', operation: 'set', value: carry.rested }));
        // Move foreign instance-anchored effects (a temp buff, a delayed trigger) from
        // the old champion onto the new level, so leveling doesn't silently drop them.
        if (current) actions.push(...reanchorChampionEffects(state, current.id, current.entityId, cardId));
        // Register the new champion's triggers/modifiers; On-Enter triggers key on
        // the MOVE_ENTITY into the field above (see enterTrigger) — e.g. Rai's "put
        // two enlighten" — and fire on the next settle.
        actions.push(...registerEntityEffects(card, behavior));
        return actions;
    }

    // Regalia enters the field awake; weapons seed their durability counter.
    const actions: GameAction[] = [
        moveEntity({ entityId: cardId, toField: 'field', toPlayerId: actor }),
        modifyEntityCounter({ entityId: cardId, counterKey: 'rested', operation: 'set', value: false }),
    ];
    if (behavior.durability !== undefined) {
        actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'durability', operation: 'set', value: behavior.durability }));
    }
    actions.push(...registerEntityEffects(card, behavior));
    return actions;
}

/** A GENERATE_RANDOM step that banishes one random memory card: pick an index
 *  uniformly over the CURRENT memory. Its `then` (PAY_MEMORY_COST) reads the roll
 *  at `_random`, banishes that card, and either continues or places the card. */
function randomBanishStep(actor: string, memorySize: number, remaining: number, cardId: string): GameAction {
    return generateRandom({
        spec: { mode: 'int', min: 0, max: memorySize - 1 },
        then: { type: 'PAY_MEMORY_COST', playerId: actor, payload: { remaining, cardId } },
    });
}

const materialize: GAAction = {
    id: 'MATERIALIZE',
    guard: (state, action) => {
        const halted = haltedError(state);
        if (halted) return halted;
        const actor = action.playerId ?? '';
        if (state.turnState.phaseId !== 'materialize') return 'Materialize is only legal during your Materialize phase.';
        if (actor !== state.turnState.activePlayerId) return 'Only the turn player may materialize.';
        if (state.counters.priority !== actor) return `${actor} does not have Opportunity.`;
        if (state.counters.materialized_this_turn[actor]) return 'You have already materialized this turn.';

        const cardId = action.payload?.cardId as string | undefined;
        const card = (state.fields.material_deck[actor] ?? []).find(c => c.id === cardId);
        if (!card) return `Card '${cardId}' is not in ${actor}'s material deck.`;
        const behavior = getCardBehavior(getGrandArchiveDsl(), card);
        if (behavior.type !== 'champion' && behavior.type !== 'regalia') {
            return `Only regalia or champion cards may be materialized (got '${behavior.type}').`;
        }
        // ELEMENT LEGALITY (2026-07-05): non-Norm REGALIA need the element
        // activated. Champions are exempt — materializing one is HOW an
        // element gets activated in the first place.
        if (behavior.type === 'regalia' && behavior.element && behavior.element !== 'NORM'
            && !championElements(state, actor).has(behavior.element)) {
            return `'${card.name ?? card.entityId}' is ${behavior.element} — your champion hasn't activated that element.`;
        }
        if (behavior.type === 'champion') {
            const ok = validateLevelUp(state, actor, behavior);
            if (ok !== true) return ok;
        }
        return validateMemoryPayment(state, actor, printedMemoryCost(behavior), action.payload?.floatingMemory);
    },
    // ENUMERATE (2026-07-04, client offers): one shape per material-deck card,
    // with the default memory payment (random banish, no Floating Memory
    // substitution) — the client recomposes `floatingMemory` when it matters.
    // Guard-filtered, so the once-per-turn latch / phase / level gates hold.
    enumerate: (state, playerId) => {
        const out: GameAction[] = [];
        for (const card of state.fields.material_deck[playerId] ?? []) {
            const shape: GameAction = { type: 'MATERIALIZE', playerId, payload: { cardId: card.id } };
            if (materialize.guard!(state, shape, { origin: 'external' }) === true) out.push(shape);
        }
        return out;
    },
    execute: (state, action) => {
        const actor = action.playerId!;
        const cardId = action.payload!.cardId as string;
        const card = state.fields.material_deck[actor]!.find(c => c.id === cardId)!;
        const cost = printedMemoryCost(getCardBehavior(getGrandArchiveDsl(), card));
        const floating = (action.payload?.floatingMemory as string[] | undefined) ?? [];
        const randomCount = cost - floating.length;

        const actions: GameAction[] = [
            // The 1/turn latch and the pass-reset (any action reopens the response window).
            modifyCounter({ counterId: 'materialized_this_turn', playerId: actor, operation: 'set', value: true }),
            modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
            // Floating Memory is paid first: banish the chosen graveyard cards.
            ...floating.map(id => moveEntity({ entityId: id, toField: 'banish', toPlayerId: actor })),
        ];

        if (randomCount > 0) {
            // Kick off the random-banish continuation over the current memory;
            // the placement happens once the last banish resolves (in PAY_MEMORY_COST).
            actions.push(randomBanishStep(actor, (state.fields.memory[actor] ?? []).length, randomCount, cardId));
        } else {
            actions.push(...materializeCardActions(state, actor, cardId));
        }
        return actions;
    },
};

const payMemoryCost: GAAction = {
    id: 'PAY_MEMORY_COST',
    // Internal-only: a step of the materialize random-banish chain.
    guard: internalOnly,
    execute: (state, action) => {
        const actor = action.playerId!;
        const cardId = action.payload!.cardId as string;
        const remaining = action.payload!.remaining as number;
        const roll = action.payload![RANDOM_RESULT_KEY] as number;

        const memory = state.fields.memory[actor] ?? [];
        const target = memory[roll];
        const banish = target ? [moveEntity({ entityId: target.id, toField: 'banish', toPlayerId: actor })] : [];

        const nextRemaining = remaining - 1;
        if (nextRemaining <= 0) {
            return [...banish, ...materializeCardActions(state, actor, cardId)];
        }
        // After this banish the memory shrinks by one; the next roll ranges over
        // that smaller pool (validation guarantees it stays non-empty).
        return [...banish, randomBanishStep(actor, memory.length - 1, nextRemaining, cardId)];
    },
};

export const materializeActions: Record<string, GAAction> = {
    [materialize.id]: materialize,
    [payMemoryCost.id]: payMemoryCost,
};
