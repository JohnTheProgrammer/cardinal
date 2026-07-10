import { GameState, GameAction, GameActionDefinition } from '../../engine/types.js';
import {
    modifyEntityCounter, removeEntity, findEntity, getCardBehavior, internalOnly,
} from '../../engine/index.js';
import { modifyCounter, moveEntity } from './writes.js';
import { haltedError, createStackPriorityAction } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef, GACardInstance } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';
import { effectiveReserveCost, validateReservePayment, payReserve, registerEntityEffects, championOf, controlsEnlightenBlocker, championElements } from './utils.js';
import { mintAbilityOntoStack } from './effects.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;
type GAAction = GameActionDefinition<GACounters, GAFields, GACardDef, GAEntityDef>;

// ─── The Effects Stack (GA's stack) + Opportunity + speed ───────────────────────
//
// The stack-as-DSL-pattern, GA flavor (mirrors MTG's, spec §8): the `stack` field
// is an ordered global zone; ACTIVATE moves a card onto it (top = last), and
// resolution pops the top (LIFO). Resolution rides Opportunity (GA's priority):
// all players passing over a NON-empty stack resolves the top instead of advancing
// the phase — only an all-pass over an EMPTY stack lets the phase advance. Any
// activation resets the pass count and returns Opportunity to the actor, which is
// what creates response windows. Speed gates timing: FAST activates whenever you
// hold Opportunity; SLOW (and ally summon) only for the turn player, in the Main
// phase, with an empty stack ("sorcery speed").

/** A phase advances only on an all-pass over an EMPTY stack. While the stack
 *  holds an object, all-passing resolves its top instead (see EXCHANGE_PRIORITY)
 *  — the phase freezes until it clears. Combat needs no carve-out here: the
 *  combat steps are themselves phases (phases.ts), entered via Main's `next`
 *  routing, and each advances on this same condition. */
export function stackShouldAdvance(state: GAState): boolean {
    return (state.counters.consecutive_passes ?? 0) >= state.players.length
        && state.fields.stack.length === 0;
}

/** The speed at which a card is activated onto the stack, or undefined if it
 *  can't be (champions/regalia materialize instead). Summoning an ally and
 *  playing an attack card (into the champion's intent) are both sorcery-speed. */
export function cardSpeed(behavior: GACardDef): 'fast' | 'slow' | undefined {
    if (behavior.type === 'action') return behavior.speed ?? 'slow';
    if (behavior.type === 'ally') return 'slow';
    if (behavior.type === 'attack') return 'slow';
    return undefined;
}

/** Stack-aware Opportunity pass. Reuses the shared priority guard shape but
 *  implements resolve-instead-of-advance: all players passing over a non-empty
 *  stack resets the passes, returns Opportunity to the turn player, and resolves
 *  the top. Frozen during a pending choice and after game over. */
const exchangePriority: GAAction = {
    // The stack resolution loop (pass/rotate + "all pass over a non-empty stack ⇒
    // resolve top") is the shared factory; GA supplies its stack field, its
    // resolve-top action shape, and the "Opportunity" wording. Combat needs no
    // carve-out — its steps are ordinary priority phases (phases.ts).
    ...createStackPriorityAction<GACounters, GAFields, GACardDef, GAEntityDef>({
        stackField: 'stack',
        resolveTopAction: { type: 'RESOLVE_TOP_OF_STACK' },
        noPriorityMessage: (playerId, current) =>
            `Player '${playerId}' does not have Opportunity (current: '${current}').`,
    }),
    // ENUMERATE (2026-07-04, client offers): the pass is a single shape,
    // legal exactly when the guard says so.
    enumerate: (state, playerId) => {
        const shape: GameAction = { type: 'EXCHANGE_PRIORITY', playerId };
        return exchangePriority.guard!(state, shape, { origin: 'external' }) === true ? [shape] : [];
    },
};

/** Activate a main-deck card (ally or action) onto the Effects Stack, paying its
 *  reserve cost from hand (chosen `payment` payload). The actor retains
 *  Opportunity and the pass count resets — the response window. */
const activate: GAAction = {
    id: 'ACTIVATE',
    guard: (state, action) => {
        const halt = haltedError(state);
        if (halt) return halt;
        const actor = action.playerId ?? '';
        if (state.counters.priority !== actor) return `${actor} does not have Opportunity.`;

        const cardId = action.payload?.cardId as string | undefined;
        const card = (state.fields.hand[actor] ?? []).find(c => c.id === cardId);
        if (!card) return `Card '${cardId}' is not in ${actor}'s hand.`;

        const behavior = getCardBehavior(getGrandArchiveDsl(), card);
        const speed = cardSpeed(behavior);
        if (!speed) return `A '${behavior.type}' card can't be activated onto the stack.`;
        // ELEMENT LEGALITY (RULES FIX 2026-07-05, user report: Crux cards were
        // playable without Crux activated): non-Norm cards require the element
        // among the champion lineage's activated elements. The util existed;
        // the guard never consulted it.
        if (behavior.element && behavior.element !== 'NORM'
            && !championElements(state, actor).has(behavior.element)) {
            return `'${card.name ?? card.entityId}' is ${behavior.element} — your champion hasn't activated that element.`;
        }
        if (speed === 'slow') {
            if (actor !== state.turnState.activePlayerId) return 'Slow cards may only be activated by the turn player.';
            // The Main-phase check also excludes combat: its steps are their own
            // phases now, so mid-combat the pointer reads combat_*, not 'main'.
            if (state.turnState.phaseId !== 'main') return 'Slow cards may only be activated during your Main phase.';
            if (state.fields.stack.length > 0) return 'Slow cards may only be activated while the Effects Stack is empty.';
        }
        // Targets are chosen NOW (they ride the payload, never a pending choice);
        // a card with no legal target for its declared restriction can't be activated.
        if (behavior.validateTargets) {
            const tv = behavior.validateTargets(state, action.payload?.target, card, actor);
            if (tv !== true) return tv;
        }
        // Additional activation cost (sacrifice / return-to-deck / optional reserve):
        // chosen up front on payload.cost, gates legality here.
        if (behavior.additionalCost) {
            const ac = behavior.additionalCost(state, card, actor, action.payload?.cost);
            if (ac.error) return ac.error;
        }
        return validateReservePayment(state, actor, action.payload?.payment, effectiveReserveCost(state, actor, behavior), cardId);
    },
    execute: (state, action) => {
        const actor = action.playerId!;
        const cardId = action.payload!.cardId as string;
        const payment = (action.payload?.payment as string[] | undefined) ?? [];
        const behavior = getCardBehavior(getGrandArchiveDsl(), (state.fields.hand[actor] ?? []).find(c => c.id === cardId)!);
        // A Mage ACTION card's activation carries a per-turn ordinal (computed at
        // emit time, simultaneity law) so "your first Mage action each turn" reads a
        // fixed number — Rai, Archmage's inherited trigger keys on ordinal === 1.
        const isMageAction = behavior.type === 'action' && (behavior.classes ?? []).includes('MAGE');
        const mageOrdinal = (state.counters.mage_actions_this_turn[actor] ?? 0) + 1;
        // Pay the additional cost (if any) up front — before the card leaves hand, so
        // a self-stamp (Crux Sight's upgrade marker) travels with it to the stack.
        const additional = behavior.additionalCost
            ? (behavior.additionalCost(state, (state.fields.hand[actor] ?? []).find(c => c.id === cardId)!, actor, action.payload?.cost).pay ?? [])
            : [];
        return [
            ...payReserve(actor, payment),
            ...additional,
            // Persist the controller — and the chosen target, if any — on the card
            // (it resolves later, in a different state) before it moves to the stack.
            modifyEntityCounter({ entityId: cardId, counterKey: 'controller', operation: 'set', value: actor }),
            ...(action.payload?.target !== undefined
                ? [modifyEntityCounter({ entityId: cardId, counterKey: 'target', operation: 'set', value: action.payload.target as string })]
                : []),
            ...(isMageAction ? [
                modifyCounter({ counterId: 'mage_actions_this_turn', playerId: actor, operation: 'add', value: 1 }),
                { type: 'MAGE_ACTION_ACTIVATED', playerId: actor, payload: { player: actor, ordinal: mageOrdinal } } as GameAction,
            ] : []),
            moveEntity({ entityId: cardId, toField: 'stack', toPlayerId: actor }),
            modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
            modifyCounter({ counterId: 'priority', operation: 'set', value: actor }),
        ];
    },
    // ENUMERATE (2026-07-04, client offers): one shape per activatable hand
    // card, carrying a CANONICAL reserve payment (the first K other hand
    // cards, K = effective cost) — a valid default the client may recompose
    // (compose-a-set UI); the guard revalidates whatever is submitted.
    // Targeted cards get one shape per legal candidate (universe: every
    // field unit + every player); the untargeted shape is also tried for
    // optional-target cards. Cards whose additionalCost rejects the empty
    // default are NOT offered — meaningful offers over completeness.
    enumerate: (state, playerId) => {
        const out: GameAction[] = [];
        const hand = state.fields.hand[playerId] ?? [];
        const dsl = getGrandArchiveDsl();
        const targetUniverse: string[] = [
            ...state.players.flatMap(pid => (state.fields.field[pid] ?? []).map(u => u.id)),
            ...state.players,
        ];
        for (const card of hand) {
            const behavior = getCardBehavior(dsl, card);
            if (!cardSpeed(behavior)) continue; // not stack-activatable at all
            const cost = effectiveReserveCost(state, playerId, behavior);
            const payment = hand.filter(c => c.id !== card.id).slice(0, cost).map(c => c.id);
            const payloads: Record<string, unknown>[] = [{ cardId: card.id, payment }];
            if (behavior.validateTargets) {
                for (const t of targetUniverse) payloads.push({ cardId: card.id, payment, target: t });
            }
            for (const payload of payloads) {
                const shape: GameAction = { type: 'ACTIVATE', playerId, payload };
                if (activate.guard!(state, shape, { origin: 'external' }) === true) out.push(shape);
            }
        }
        return out;
    },
};

/** Pure marker emitted by ACTIVATE for a Mage ACTION card, carrying its per-turn
 *  ordinal — the "first Mage action each turn" event Rai, Archmage observes. */
const mageActionActivated: GAAction = {
    id: 'MAGE_ACTION_ACTIVATED',
    guard: internalOnly,
    execute: () => [],
};

/** Resolve the top of the Effects Stack (LIFO). Allies summon to the field awake
 *  and undamaged; actions run their effect (none in the Wave 0 data-only pool)
 *  then go to the graveyard. Internal-only — driven by EXCHANGE_PRIORITY. */
const resolveTop: GAAction = {
    id: 'RESOLVE_TOP_OF_STACK',
    guard: internalOnly,
    execute: (state) => {
        const stack = state.fields.stack;
        const top = stack[stack.length - 1];
        if (!top) return [];
        const behavior = getCardBehavior(getGrandArchiveDsl(), top);
        const controller = (top.counters?.controller as string | undefined)
            ?? top.owner ?? state.turnState.activePlayerId!;

        if (behavior.type === 'ally') {
            return [
                moveEntity({ entityId: top.id, toField: 'field', toPlayerId: controller }),
                // Most allies enter awake; some enter rested (Crusader of Aesa).
                modifyEntityCounter({ entityId: top.id, counterKey: 'rested', operation: 'set', value: behavior.entersRested === true }),
                modifyEntityCounter({ entityId: top.id, counterKey: 'damage', operation: 'set', value: 0 }),
                // Register its declared triggers / modifiers as it enters play (mirrors
                // HS minion summon). On-Enter triggers key on this MOVE_ENTITY into the
                // field (see enterTrigger) and fire on the next settle.
                ...registerEntityEffects(top, behavior),
            ];
        }

        // An attack card resolves into its controller's champion intent — its power
        // fuels the champion's next attack, then it's spent to the graveyard. Register
        // its declared triggers as it enters intent (intent is a live zone): an On-Hit
        // trigger (Wind Cutter) keys on the CHAMPION_HIT event and looks back as the
        // card is spent to the graveyard.
        if (behavior.type === 'attack') {
            return [
                moveEntity({ entityId: top.id, toField: 'intent', toPlayerId: controller }),
                ...registerEntityEffects(top, behavior),
            ];
        }

        // A triggered ability resolves its carried effect and then ceases to exist
        // (removed, never sent to a graveyard — it was never a card in a zone).
        if (behavior.type === 'ability') {
            const actions: GameAction[] = [];
            if (behavior.resolveEffect) actions.push(...behavior.resolveEffect(state, top, controller, undefined));
            actions.push(removeEntity({ entityId: top.id }));
            return actions;
        }

        // A spell/action resolves its effect against the target chosen at activation
        // (stamped on the card), then goes to the graveyard. A target that died in
        // the interim is a no-op inside the effect (DAMAGE_TARGET self-fizzles).
        const target = top.counters?.target as string | undefined;
        const actions: GameAction[] = [];
        if (behavior.resolveEffect) {
            actions.push(...behavior.resolveEffect(state, top, controller, target));
        }
        const zone = behavior.resolveZone?.(state, top, controller) ?? 'graveyard';
        actions.push(moveEntity({ entityId: top.id, toField: zone, toPlayerId: controller }));
        return actions;
    },
};

/** The universal champion ability: "remove three enlighten counters from your
 *  champion to draw a card." An activated ability at instant speed — usable
 *  whenever you hold Opportunity — so it goes on the Effects Stack (its cost, the
 *  three counters, is paid up front on activation; the draw resolves on the stack). */
const activateEnlighten: GAAction = {
    id: 'ACTIVATE_ENLIGHTEN',
    guard: (state, action) => {
        const halt = haltedError(state);
        if (halt) return halt;
        const actor = action.playerId ?? '';
        if (state.counters.priority !== actor) return `${actor} does not have Opportunity.`;
        const champ = championOf(state, actor);
        if (!champ) return `${actor} has no champion.`;
        const enlighten = (champ.counters?.enlighten as number | undefined) ?? 0;
        if (enlighten < 3) return `Your champion has ${enlighten} enlighten — three are required to draw.`;
        if (controlsEnlightenBlocker(state, actor)) return "You can't remove enlighten counters to pay for costs (Mana Limiter).";
        return true;
    },
    execute: (state, action) => {
        const actor = action.playerId!;
        const champ = championOf(state, actor)!;
        return [
            modifyEntityCounter({ entityId: champ.id, counterKey: 'enlighten', operation: 'add', value: -3 }),
            ...mintAbilityOntoStack(state, actor, [{ type: 'DRAW_CARD', payload: { playerId: actor } }], championOf(state, actor)?.entityId ?? undefined),
        ];
    },
    // ENUMERATE (2026-07-04, client offers): a single payload-less shape.
    enumerate: (state, playerId) => {
        const shape: GameAction = { type: 'ACTIVATE_ENLIGHTEN', playerId };
        return activateEnlighten.guard!(state, shape, { origin: 'external' }) === true ? [shape] : [];
    },
};

/** Activate a regalia's ability ("Banish this regalia: draw a card", etc.). Costs
 *  are paid up front on activation (banish self); the effect is minted onto the
 *  Effects Stack, like the enlighten ability. Slow abilities are sorcery-speed;
 *  the rest are instant (usable whenever you hold Opportunity). */
const activateRegalia: GAAction = {
    id: 'ACTIVATE_REGALIA',
    guard: (state, action) => {
        const halt = haltedError(state);
        if (halt) return halt;
        const actor = action.playerId ?? '';
        if (state.counters.priority !== actor) return `${actor} does not have Opportunity.`;

        const cardId = action.payload?.cardId as string | undefined;
        const loc = cardId ? findEntity(state, cardId) : undefined;
        const card = loc?.entity as GACardInstance | undefined;
        if (!card || loc?.playerId !== actor || loc?.fieldName !== 'field') {
            return `Card '${cardId}' is not a regalia on your field.`;
        }
        const ability = getCardBehavior(getGrandArchiveDsl(), card).activated;
        if (!ability) return `'${cardId}' has no activated ability.`;
        if (ability.speed === 'slow') {
            if (actor !== state.turnState.activePlayerId) return 'This ability is slow — only on your turn.';
            // Main-phase check also excludes combat (the combat steps are phases).
            if (state.turnState.phaseId !== 'main') return 'This ability is slow — only during your Main phase.';
            if (state.fields.stack.length > 0) return 'This ability is slow — only while the Effects Stack is empty.';
        }
        if (ability.rest && card.counters?.rested) return `'${cardId}' is already rested.`;
        if (ability.enlightenCost) {
            const champ = championOf(state, actor);
            if (!champ) return `${actor} has no champion.`;
            const enl = (champ.counters?.enlighten as number | undefined) ?? 0;
            if (enl < ability.enlightenCost) return `Your champion has ${enl} enlighten — ${ability.enlightenCost} required.`;
            if (controlsEnlightenBlocker(state, actor)) return "You can't remove enlighten counters to pay for costs (Mana Limiter).";
        }
        if (ability.durabilityCost) {
            const dur = (card.counters?.durability as number | undefined) ?? 0;
            if (dur < ability.durabilityCost) return `'${cardId}' has ${dur} durability — ${ability.durabilityCost} required.`;
        }
        if (ability.condition) {
            const c = ability.condition(state, card, actor);
            if (c !== true) return c;
        }
        if (ability.targets) {
            const t = ability.targets(state, action.payload?.target, card, actor);
            if (t !== true) return t;
        }
        return true;
    },
    execute: (state, action) => {
        const actor = action.playerId!;
        const cardId = action.payload!.cardId as string;
        const card = findEntity(state, cardId)!.entity as GACardInstance;
        const ability = getCardBehavior(getGrandArchiveDsl(), card).activated!;
        const target = action.payload?.target as string | undefined;
        // Compute the effect against the current state (self still on field), pay the
        // costs (rest / remove enlighten / banish self), then mint it onto the stack.
        const effect = ability.effect(state, card, actor, target);
        const actions: GameAction[] = [];
        if (ability.rest) actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'rested', operation: 'set', value: true }));
        if (ability.enlightenCost) {
            const champ = championOf(state, actor)!;
            actions.push(modifyEntityCounter({ entityId: champ.id, counterKey: 'enlighten', operation: 'add', value: -ability.enlightenCost }));
        }
        if (ability.durabilityCost) {
            actions.push(modifyEntityCounter({ entityId: cardId, counterKey: 'durability', operation: 'add', value: -ability.durabilityCost }));
        }
        if (ability.banishSelf) actions.push(moveEntity({ entityId: cardId, toField: 'banish', toPlayerId: actor }));
        actions.push(...mintAbilityOntoStack(state, actor, effect, card.entityId));
        return actions;
    },
    // ENUMERATE (2026-07-04, client offers): one shape per own regalia with an
    // activated ability; targeted abilities fan out over the field+players
    // universe. Guard-filtered, like ACTIVATE.
    enumerate: (state, playerId) => {
        const out: GameAction[] = [];
        const dsl = getGrandArchiveDsl();
        const targetUniverse: string[] = [
            ...state.players.flatMap(pid => (state.fields.field[pid] ?? []).map(u => u.id)),
            ...state.players,
        ];
        for (const card of state.fields.field[playerId] ?? []) {
            const ability = getCardBehavior(dsl, card).activated;
            if (!ability) continue;
            const payloads: Record<string, unknown>[] = [{ cardId: card.id }];
            if (ability.targets) {
                for (const t of targetUniverse) payloads.push({ cardId: card.id, target: t });
            }
            for (const payload of payloads) {
                const shape: GameAction = { type: 'ACTIVATE_REGALIA', playerId, payload };
                if (activateRegalia.guard!(state, shape, { origin: 'external' }) === true) out.push(shape);
            }
        }
        return out;
    },
};

export const stackActions: Record<string, GAAction> = {
    [exchangePriority.id]: exchangePriority,
    [activate.id]: activate,
    [resolveTop.id]: resolveTop,
    [activateEnlighten.id]: activateEnlighten,
    [activateRegalia.id]: activateRegalia,
    [mageActionActivated.id]: mageActionActivated,
};
