import { GameState, GameAction, GameActionDefinition, RANDOM_RESULT_KEY } from '../../engine/types.js';
import { modifyEntityCounter, revealEntity, concealEntity, findEntity, getCardBehavior, addModifier, generateRandom, internalOnly } from '../../engine/index.js';
import { modifyCounter, moveEntity, placeEntity } from './writes.js';
import { drawTopCard, TriggerFiring, postChoice, ApnapStep, ApnapTriggerPolicy, emitApnapTriggerSteps, createOrderTriggersChoice } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef, GACardInstance } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';
import { championClassMatches, championOf, targetAlly, targetUnit, isWeapon, choiceTemplateId } from './utils.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;
type GAAction = GameActionDefinition<GACounters, GAFields, GACardDef, GAEntityDef>;

// ─── Card-driven effect actions (internal; emitted by triggers/spells/abilities) ──
//
// These are never player-dispatched — a card effect or trigger enqueues them, so
// both are internalOnly. They exist because GA's card texts speak in verbs the
// phase-based turn actions don't cover: an arbitrary "draw a card" (Library Witch's
// On Death, Arcane Sight, the enlighten ability), and the semantic ally-death event
// (ALLY_DIED) that On-Death triggers observe.

/** Draw `count` (default 1) cards for a player into `toField` (default hand;
 *  Scry the Skies draws "into your memory"). A multi-draw is a CONTINUATION CHAIN,
 *  not N siblings — each draw reads the top of the deck the previous one already
 *  changed (the simultaneity law; see drawTopCard). Drawing from an empty main
 *  deck sets the deck-out loss latch (swept in onStateSettled). */
const drawCard: GAAction = {
    id: 'DRAW_CARD',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const playerId = action.payload!.playerId as string;
        const count = (action.payload?.count as number | undefined) ?? 1;
        const toField = (action.payload?.toField as string | undefined) ?? 'hand';
        if (count <= 0) return [];
        const actions = drawTopCard(state, playerId, {
            deckField: 'main_deck',
            handField: toField,
            onEmpty: (pid) => [modifyCounter({ counterId: 'decked', playerId: pid, operation: 'set', value: true })],
        });
        if (count > 1) {
            actions.push({ type: 'DRAW_CARD', payload: { playerId, count: count - 1, toField } });
        }
        return actions;
    },
};

/** The semantic ally-death event: moves the dying ally to its owner's graveyard.
 *  Emitted by the death SBA (onStateSettled) INSTEAD of a bare moveEntity so that
 *  On-Death triggers (keyed `on: 'ALLY_DIED'`, `looksBack: true`) have an event to
 *  observe — the trigger fires the settle AFTER this, when the source sits in the
 *  graveyard, then the sweep removes it. */
const allyDied: GAAction = {
    id: 'ALLY_DIED',
    guard: internalOnly,
    execute: (_state: GAState, action) => {
        const entityId = action.payload!.entityId as string;
        const playerId = action.payload!.playerId as string;
        return [moveEntity({ entityId, toField: 'graveyard', toPlayerId: playerId })];
    },
};

/** Wind Cutter's On Hit resolution (after the random roll over memory): reveal the
 *  rolled memory card; if it's WIND, return Wind Cutter (spent to the graveyard) to
 *  its owner's memory. A shrunk memory (roll now out of range) reveals nothing — a
 *  safe no-op. Internal-only — driven by the trigger's GENERATE_RANDOM continuation. */
const windCutterOnHit: GAAction = {
    id: 'WIND_CUTTER_ON_HIT',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        const cardId = action.payload!.cardId as string;
        const roll = action.payload![RANDOM_RESULT_KEY] as number;
        const revealed = (state.fields.memory[owner] ?? [])[roll];
        if (!revealed) return [];
        const actions: GameAction[] = [revealEntity({ entityIds: [revealed.id], toPlayers: 'all' })];
        if (getCardBehavior(getGrandArchiveDsl(), revealed).element === 'WIND') {
            actions.push(moveEntity({ entityId: cardId, toField: 'memory', toPlayerId: owner }));
        }
        actions.push(concealEntity({ entityIds: [revealed.id] }));
        return actions;
    },
};

/** The resolution of an optional "you may banish this regalia; if you do, draw a
 *  card" trigger (Life Essence Amulet, Surveillance Stone). A trigger returns this
 *  as its minted effect; on resolution it posts the yes/no `banish_for_draw` choice
 *  with a FRESH mint seq (so several such triggers from one batch don't collide on
 *  the choice id). The regalia may already be gone (a prior optional banish this
 *  batch) — then there is nothing to offer. */
const optionalBanishDraw: GAAction = {
    id: 'OPTIONAL_BANISH_DRAW',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        const regaliaId = action.payload!.regaliaId as string;
        const loc = findEntity(state, regaliaId);
        if (!loc || loc.fieldName !== 'field' || loc.playerId !== owner) return [];
        return postChoice(getGrandArchiveDsl(), state, 'banish_for_draw', owner, { regaliaId }, regaliaId);
    },
};

/** Arcanist's Prism's beginning-of-recollection resolution: "put all cards from
 *  your memory on the bottom of your deck in any order, then draw that many cards."
 *  Minted onto the stack by the Prism trigger; on resolution it posts the ordering
 *  choice (with a fresh seq keyed on the regalia). An empty memory is a no-op. */
const prismRecycle: GAAction = {
    id: 'PRISM_RECYCLE',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        const mem = state.fields.memory[owner] ?? [];
        if (mem.length === 0) return [];
        return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('arcanists_prism', 'order'), owner,
            { cards: JSON.stringify(mem.map(c => c.id)) }, action.payload!.regaliaId as string);
    },
};

/** Resolution of a "[Class Bonus] On Enter: target ally you control gets a
 *  temporary buff" ability (Ornamental Greatsword). A triggered-ability target is
 *  chosen at RESOLUTION (unlike a cast-time payload target), so this posts the
 *  `buff_ally` choice with a fresh seq — after re-checking the [Class Bonus] gate
 *  and that a legal ally still exists (else the ability fizzles harmlessly). */
const onEnterBuffAlly: GAAction = {
    id: 'ON_ENTER_BUFF_ALLY',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        const sourceId = action.payload!.sourceId as string;
        const loc = findEntity(state, sourceId);
        if (!loc || loc.fieldName !== 'field' || loc.playerId !== owner) return []; // source left play
        if (!championClassMatches(state, owner, getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance))) return []; // [Class Bonus]
        const hasAlly = (state.fields.field[owner] ?? []).some(u => getCardBehavior(getGrandArchiveDsl(), u).type === 'ally');
        if (!hasAlly) return []; // "target ally you control" — no legal target, so nothing happens
        return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('ornamental_greatsword', 'buff'), owner, { sourceId }, sourceId);
    },
};

/** Resolution of "On Enter: Materialize a weapon card with memory cost 0 from your
 *  material deck" (Lorraine, Wandering Warrior): a FREE tutor-materialize. Offers
 *  the mem-0 weapons in your material deck; a no-op if you have none. */
const materializeFreeWeapon: GAAction = {
    id: 'MATERIALIZE_FREE_WEAPON',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        const candidates = (state.fields.material_deck[owner] ?? []).filter(c => {
            const b = getCardBehavior(getGrandArchiveDsl(), c);
            return isWeapon(b) && (b.memoryCost ?? 0) === 0;
        });
        if (candidates.length === 0) return []; // nothing to tutor
        return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('lorraine_wandering_warrior', 'tutor'), owner,
            { candidates: JSON.stringify(candidates.map(c => c.id)) }, action.payload!.sourceId as string);
    },
};

/** Prismatic Edge's composite [Class Bonus] On-Enter. Elements are read straight
 *  off every player's memory (the "reveal" is informational only — momentary and
 *  with no mechanical effect in a headless engine, so it is omitted). WATER → draw;
 *  WIND → each opponent random-banishes from memory (WIND_BANISH chain); FIRE →
 *  a "choose a unit, deal 3" choice, posted LAST so its freeze doesn't hold up the
 *  water/wind effects queued before it. */
const prismaticEdgeEnter: GAAction = {
    id: 'PRISMATIC_EDGE_ENTER',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        const sourceId = action.payload!.sourceId as string;
        const loc = findEntity(state, sourceId);
        if (!loc || loc.fieldName !== 'field' || loc.playerId !== owner) return [];
        if (!championClassMatches(state, owner, getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance))) return []; // [Class Bonus]

        const elements = new Set<string>();
        for (const pid of state.players) {
            for (const c of state.fields.memory[pid] ?? []) {
                const el = getCardBehavior(getGrandArchiveDsl(), c).element;
                if (el) elements.add(el);
            }
        }
        const actions: GameAction[] = [];
        if (elements.has('WATER')) actions.push({ type: 'DRAW_CARD', payload: { playerId: owner } });
        if (elements.has('WIND')) actions.push({ type: 'WIND_BANISH', playerId: owner, payload: { remaining: state.players.filter(p => p !== owner) } });
        if (elements.has('FIRE')) actions.push(...postChoice(getGrandArchiveDsl(), state, choiceTemplateId('prismatic_edge', 'fire'), owner, { sourceId }, sourceId));
        return actions;
    },
};

/** WIND branch: each opponent in `remaining` banishes one card at random from their
 *  memory. Processed one opponent at a time (chained, not parallel, so the random
 *  nonce threads cleanly): fresh call finds the next opponent with a non-empty
 *  memory and rolls; the `_random` continuation banishes and recurses on the rest. */
const windBanish: GAAction = {
    id: 'WIND_BANISH',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        const remaining = action.payload!.remaining as string[];
        const roll = action.payload?.[RANDOM_RESULT_KEY] as number | undefined;
        if (roll !== undefined) {
            const opp = action.payload!.current as string;
            const target = (state.fields.memory[opp] ?? [])[roll];
            const banish = target ? [moveEntity({ entityId: target.id, toField: 'banish', toPlayerId: opp })] : [];
            return [...banish, { type: 'WIND_BANISH', playerId: owner, payload: { remaining } }];
        }
        for (let i = 0; i < remaining.length; i++) {
            const opp = remaining[i]!;
            const mem = state.fields.memory[opp] ?? [];
            if (mem.length === 0) continue;
            return [generateRandom({
                spec: { mode: 'int', min: 0, max: mem.length - 1 },
                then: { type: 'WIND_BANISH', playerId: owner, payload: { current: opp, remaining: remaining.slice(i + 1) } },
            })];
        }
        return []; // no opponent has any memory left to banish
    },
};

/** Resolution of Weaponsmith's "[Class Bonus] At the beginning of your recollection
 *  phase, put a durability counter on target weapon you control." The target is
 *  chosen at RESOLUTION, so this re-checks the source is in play, re-checks the
 *  [Class Bonus] gate, and posts the `add_durability` choice — a no-op (fizzle) if
 *  the Weaponsmith left play or you control no weapon (no legal target). */
const weaponsmithDurability: GAAction = {
    id: 'WEAPONSMITH_DURABILITY',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        const sourceId = action.payload!.sourceId as string;
        const loc = findEntity(state, sourceId);
        if (!loc || loc.fieldName !== 'field' || loc.playerId !== owner) return []; // Weaponsmith left play
        if (!championClassMatches(state, owner, getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance))) return []; // [Class Bonus]
        const hasWeapon = (state.fields.field[owner] ?? []).some(u => isWeapon(getCardBehavior(getGrandArchiveDsl(), u)));
        if (!hasWeapon) return []; // "target weapon you control" — no legal target, nothing happens
        return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('weaponsmith', 'durability'), owner, { sourceId }, sourceId);
    },
};

/** Ghost Strike's On-Attack boon: "you MAY banish a card from your material deck"
 *  for +1 champion attack power. Posts the optional `ghost_strike` choice — skipped
 *  (no boon) if the material deck is empty, since there'd be nothing to banish. */
const ghostStrikeBoon: GAAction = {
    id: 'GHOST_STRIKE_BOON',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        if ((state.fields.material_deck[owner] ?? []).length === 0) return []; // nothing to banish → no boon
        const sourceId = action.payload!.sourceId as string;
        return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('spirit_blade_ghost_strike', 'boon'), owner, { sourceId }, sourceId);
    },
};

/** Creative Shock's discard step: posted AFTER the two draws so the discard choice
 *  sees them. A no-op if your hand is empty (nothing to discard). Carries the
 *  [Class Bonus] flag through to the discard, which gates the fire-discard damage. */
const creativeShockDiscard: GAAction = {
    id: 'CREATIVE_SHOCK_DISCARD',
    guard: internalOnly,
    execute: (state: GAState, action) => {
        const owner = action.playerId!;
        if ((state.fields.hand[owner] ?? []).length === 0) return []; // nothing to discard
        return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('creative_shock', 'discard'), owner,
            { sourceId: action.payload!.sourceId as string, classBonus: action.payload!.classBonus as boolean }, action.payload!.sourceId as string);
    },
};

export const effectActions: Record<string, GAAction> = {
    [drawCard.id]: drawCard,
    [weaponsmithDurability.id]: weaponsmithDurability,
    [ghostStrikeBoon.id]: ghostStrikeBoon,
    [creativeShockDiscard.id]: creativeShockDiscard,
    [allyDied.id]: allyDied,
    [windCutterOnHit.id]: windCutterOnHit,
    [optionalBanishDraw.id]: optionalBanishDraw,
    [prismRecycle.id]: prismRecycle,
    [onEnterBuffAlly.id]: onEnterBuffAlly,
    [materializeFreeWeapon.id]: materializeFreeWeapon,
    [prismaticEdgeEnter.id]: prismaticEdgeEnter,
    [windBanish.id]: windBanish,
};

// ─── Triggered abilities on the Effects Stack ───────────────────────────────────
//
// GA's rules put a triggered ability onto the Effects Stack when it triggers; the
// stack then resolves objects ONE AT A TIME (RESOLVE_TOP_OF_STACK on an all-pass),
// which is the sequencing barrier — two On-Death draws resolve one after the other,
// each against the deck the previous already thinned, so they never read the same
// top (the simultaneity law, without a draw-specific hack). This mirrors MTG, whose
// stack sequences its death triggers the same way. Rather than a bespoke ability
// template per card, a trigger's already-computed effect actions are carried on a
// single generic `triggered_ability` object (serialized in its counters) and
// replayed on resolution.

/** The generic triggered-ability stack object: on resolution it replays the
 *  effect actions the trigger computed at fire time (serialized in `counters`). */
export const abilityTemplates: Record<string, GACardDef> = {
    triggered_ability: {
        id: 'triggered_ability',
        name: 'Triggered Ability',
        type: 'ability',
        resolveEffect: (_state, instance) =>
            JSON.parse((instance.counters?.actions as string | undefined) ?? '[]') as GameAction[],
    },
};

/** One APNAP "step": a controller and the mint-action groups for each of its
 *  simultaneously-fired triggers (one group = one triggered_ability mint). */
type TriggerStep = { controller: string; groups: GameAction[][] };

/** The mint-actions for a single firing: place a triggered_ability carrying the
 *  firing's serialized effect. `abilityId` is unique per firing (a global index),
 *  so sibling mints computed against one snapshot don't collide (spec §4.1a). */
function mintGroup(firing: TriggerFiring, abilityId: string): GameAction[] {
    return [placeEntity({
        entity: {
            id: abilityId,
            entityId: 'triggered_ability',
            // `source` = the causing card's TEMPLATE id (ADDED 2026-07-04 for
            // the client: stack thumbs render the source card's art)
            counters: {
                controller: firing.controllerId ?? '',
                actions: JSON.stringify(firing.actions),
                source: firing.effect.sourceTemplateId,
            },
        } as { id: string; entityId: string } & Record<string, unknown>,
        toField: 'stack',
    })];
}

/** Group firings into APNAP steps: the turn player first, then each opponent in
 *  turn order (GA's "simultaneous selection" — the turn player selects/orders
 *  first). Stable within a controller (registration order). Each firing gets a
 *  distinct ability id from `base` so ids never collide. */
function buildTriggerSteps(state: GAState, firings: TriggerFiring[]): TriggerStep[] {
    const ap = state.turnState.activePlayerId ?? '';
    const rank = (pid: string | null) => (pid === ap ? 0 : 1 + Math.max(0, state.players.indexOf(pid ?? '')));
    const base = state.counters.entity_seq ?? 0;
    const ordered = firings
        .map((f, i) => ({ f, i }))
        .sort((a, b) => (rank(a.f.controllerId) - rank(b.f.controllerId)) || (a.i - b.i));

    const steps: TriggerStep[] = [];
    ordered.forEach(({ f }, globalIdx) => {
        const group = mintGroup(f, `ability_${base + globalIdx}`);
        const controller = f.controllerId ?? '';
        const last = steps[steps.length - 1];
        if (last && last.controller === controller) last.groups.push(group);
        else steps.push({ controller, groups: [group] });
    });
    return steps;
}

/** Close the trigger-minting: open the response window (mirrors ACTIVATE) — passes
 *  reset and the turn player takes Opportunity — so the stack then resolves the
 *  minted abilities one-at-a-time on the following all-pass. */
function finalizeMinting(state: GAState): GameAction[] {
    return [
        modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
        modifyCounter({ counterId: 'priority', operation: 'set', value: state.turnState.activePlayerId }),
    ];
}

/** GA's binding of the shared APNAP ordering: post the `order_triggers` choice via
 *  the GA dsl, and finalize each minting by opening the response window. */
const gaApnapPolicy: ApnapTriggerPolicy = {
    postOrderChoice: (state, chooser, groups, rest) =>
        postChoice(getGrandArchiveDsl(), state, 'order_triggers', chooser,
            { groups: JSON.stringify(groups), rest: JSON.stringify(rest) }, chooser),
    finalize: (state) => finalizeMinting(state as GAState),
};

/** Put a SINGLE ability (an activated ability's effect, e.g. the enlighten draw)
 *  onto the Effects Stack carrying `actions`, and open the response window. The
 *  actor keeps Opportunity; the effect resolves on the following all-pass. Used by
 *  activated abilities, which — like triggers — go on the stack in GA. */
export function mintAbilityOntoStack(state: GAState, controllerId: string, actions: GameAction[], sourceTemplateId?: string): GameAction[] {
    const base = state.counters.entity_seq ?? 0;
    return [
        placeEntity({
            entity: {
                id: `ability_${base}`,
                entityId: 'triggered_ability',
                // `source` — see mintGroup (client renders the causing card)
                counters: {
                    controller: controllerId,
                    actions: JSON.stringify(actions),
                    ...(sourceTemplateId !== undefined ? { source: sourceTemplateId } : {}),
                },
            } as { id: string; entityId: string } & Record<string, unknown>,
            toField: 'stack',
        }),
        modifyCounter({ counterId: 'entity_seq', operation: 'add', value: 1 }),
        modifyCounter({ counterId: 'consecutive_passes', operation: 'set', value: 0 }),
        modifyCounter({ counterId: 'priority', operation: 'set', value: controllerId }),
    ];
}

/**
 * Sequence simultaneously-fired triggers onto the Effects Stack in APNAP order,
 * so the stack resolves them one-at-a-time (the barrier that stops simultaneous
 * same-controller draws from racing the deck top). Returns [] when nothing fired.
 * `entity_seq` is bumped up front (ids were assigned from its current value), so a
 * deferred order-choice's later mints still don't collide with future ids.
 */
export function sequenceTriggerFirings(state: GAState, firings: TriggerFiring[]): GameAction[] {
    if (firings.length === 0) return [];
    const steps = buildTriggerSteps(state, firings);
    return [
        modifyCounter({ counterId: 'entity_seq', operation: 'add', value: firings.length }),
        ...emitApnapTriggerSteps(state, steps, gaApnapPolicy),
    ];
}

/** The turn-structure choice by which a player orders their OWN simultaneously-
 *  triggered abilities before they go on the Effects Stack (MTG's rule; GA's
 *  "the turn player selects first"). `order[k]` is the index of the group to place
 *  k-th — first placed sits deepest and resolves last (LIFO). */
export const abilityChoices: Record<string, GACardDef> = {
    order_triggers: {
        id: 'order_triggers',
        name: 'Order your simultaneous triggered abilities',
        type: 'choice',
        ...createOrderTriggersChoice(gaApnapPolicy),
    },

    /** The optional "banish this regalia to draw a card?" prompt (posted by
     *  OPTIONAL_BANISH_DRAW). Declining is always legal (Totality Law); banishing
     *  is a no-op if the regalia is already gone. */
    banish_for_draw: {
        id: 'banish_for_draw',
        name: 'Banish this regalia to draw a card?',
        type: 'choice',
        // ENUMERATE (2026-07-05): booleans are outside the generic soup —
        // without this the bot deadlocks on the prompt.
        enumerateAnswers: () => [{ banish: false }, { banish: true }],
        validateAnswer: (_state, _choice, answer) =>
            (typeof answer === 'object' && answer !== null && typeof (answer as { banish?: unknown }).banish === 'boolean')
            || 'Answer must be { banish: boolean }.',
        resolveChoice: (state, choice, answer, chooserId) => {
            if (!(answer as { banish: boolean }).banish) return [];
            const regaliaId = choice.counters!.regaliaId as string;
            if (!findEntity(state, regaliaId)) return []; // gone since the offer
            return [
                moveEntity({ entityId: regaliaId, toField: 'banish', toPlayerId: chooserId }),
                { type: 'DRAW_CARD', payload: { playerId: chooserId } },
            ];
        },
    },
};
