import { GameState, GameAction, SettleResult } from '../../engine/types.js';
import {
    createGameState, settleState, shuffle, getCardBehavior, moveEntity,
    visibleToOwner, visibleToNone,
} from '../../engine/index.js';
import { sweepEffects, collectTriggerFirings, sweepGameOver, pendingChoice, resolveReplacements, hydrateDecks, validateSingleDeck } from '../shared.js';
import { modifyCounter } from './writes.js';
import { GACounters, GAFields, GACardDef, GAEntityDef, GACardInstance } from './types.js';
import { GADsl, bindGrandArchiveDsl, getGrandArchiveDsl } from './dsl-ref.js';
import { grandArchiveCards, grandArchiveCardTypes } from './cards.js';
import { grandArchivePhases, grandArchiveTurns, recollectionReturnToHand } from './phases.js';
import { grandArchiveGameActions } from './actions.js';
import { combatChoices } from './combat.js';
import { stampAnswerShapes } from './answerShapes.js';
import { abilityTemplates, abilityChoices, sequenceTriggerFirings } from './effects.js';
import { glimpseChoices } from './glimpse.js';
import { championOf, effectiveAllyLife, isWeapon, choiceTemplateId } from './utils.js';
import { GA_REPLACEMENTS } from './prevention.js';

// Barrel: this index is the single public entry point for the GA DSL.
export * from './types.js';
export * from './dsl-ref.js';
export * from './cards.js';
export * from './phases.js';
export * from './actions.js';
export * from './utils.js';
export * from './decks.js';

// Effects (modifiers/triggers/replacements) are alive only while their anchor is
// in one of these zones — a unit on the field or an object on the stack. An
// effect anchored to a card that has left for a graveyard/banishment is dangling
// and gets swept (the Divine-Shield-leak class the shared machinery guards).
// Live zones for effect liveness (sweep + trigger collection). `intent` is live so
// an attack card's On-Hit trigger survives while the card waits in intent to be
// spent; it fires (looks-back) as the champion attack sends the card to the graveyard.
export const GA_LIVE_FIELDS = ['field', 'stack', 'intent'];

// Zones where an INHERITED-flagged effect stays live though it isn't "in play":
// a passed-level champion sits in `lineage`, and its inherited ability (Rai,
// Archmage) keeps firing from there. Only inherited-flagged effects benefit — a
// passed champion's ordinary (one-shot On-Enter) effects are still dangling.
export const GA_INHERITED_FIELDS = ['lineage'];
const GA_LIFECYCLE = { liveFields: GA_LIVE_FIELDS, inheritedFields: GA_INHERITED_FIELDS };

/** Opening hand size — the level-0 spirit champion's "On Enter: draw seven".
 *  Both spirits draw seven; dealt directly in onSetup (there is no mulligan). */
const OPENING_HAND = 7;

/** A champion's current LIFE stat (static today; folds temporary "+level"/life
 *  effects in later waves — joins the calculate* family then). */
function calculateLife(champ: GACardInstance): number | undefined {
    return getCardBehavior(getGrandArchiveDsl(), champ).life;
}

export const grandArchiveDsl: GADsl = {
    counters: [
        { id: 'priority', name: 'Opportunity', type: 'player', initialValue: '', perPlayer: false },
        { id: 'consecutive_passes', name: 'Consecutive Passes', type: 'number', initialValue: 0, perPlayer: false },
        { id: 'entity_seq', name: 'Entity Sequence', type: 'number', initialValue: 0, perPlayer: false },
        { id: 'game_over', name: 'Game Over', type: 'boolean', initialValue: false, perPlayer: false },
        { id: 'winner', name: 'Winner', type: 'string', initialValue: '', perPlayer: false },
        { id: 'decked', name: 'Drew From Empty Deck', type: 'boolean', initialValue: false, perPlayer: true },
        { id: 'materialized_this_turn', name: 'Materialized This Turn', type: 'boolean', initialValue: false, perPlayer: true },
        { id: 'attacks_this_turn', name: 'Attacks This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'mage_actions_this_turn', name: 'Mage Actions This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'champion_attacked_this_turn', name: 'Champion Attacked This Turn', type: 'boolean', initialValue: false, perPlayer: true },
        { id: 'champion_dealt_combat_damage_this_turn', name: 'Champion Dealt Combat Damage This Turn', type: 'boolean', initialValue: false, perPlayer: true },
        { id: 'pending_recollection', name: 'Pending Recollection', type: 'boolean', initialValue: false, perPlayer: true },
    ],
    fields: [
        { id: 'main_deck', name: 'Main Deck', isOrdered: true, perPlayer: true, visibility: visibleToNone },
        { id: 'material_deck', name: 'Material Deck', isOrdered: true, perPlayer: true, visibility: visibleToOwner },
        { id: 'hand', name: 'Hand', isOrdered: false, perPlayer: true, visibility: visibleToOwner },
        { id: 'memory', name: 'Memory Zone', isOrdered: true, perPlayer: true, visibility: visibleToOwner },
        { id: 'graveyard', name: 'Graveyard', isOrdered: true, perPlayer: true },
        { id: 'banish', name: 'Banishment', isOrdered: true, perPlayer: true },
        { id: 'field', name: 'Field', isOrdered: false, perPlayer: true },
        { id: 'lineage', name: 'Lineage', isOrdered: true, perPlayer: true },
        { id: 'intent', name: 'Intent', isOrdered: true, perPlayer: true },
        { id: 'stack', name: 'Effects Stack', isOrdered: true, perPlayer: false },
        { id: 'combat', name: 'Combat', isOrdered: true, perPlayer: false },
        { id: 'pending_choices', name: 'Pending Choices', isOrdered: true, perPlayer: false },
    ],
    cardTypes: grandArchiveCardTypes,
    phases: grandArchivePhases,
    turns: grandArchiveTurns,
    gameActions: grandArchiveGameActions,
    // Card templates + the turn-structure combat choice templates (intercept,
    // retaliation) + the generic triggered-ability stack object + the
    // order-your-triggers choice.
    cards: { ...grandArchiveCards, ...combatChoices, ...abilityTemplates, ...abilityChoices, ...glimpseChoices },

    // ── onSetup — distribute both decks, seat the level-0 champion, deal the
    // opening hand ────────────────────────────────────────────────────────────
    // No mulligan in GA (verified): the opening hand is entirely the level-0
    // spirit champion's "On Enter: draw seven", dealt here. The setup→play gate
    // therefore passes immediately.
    setup: {
        onSetup: (state, rawConfig) => {
            // Bind the first-actor counter now that player ids exist — the
            // engine interprets no sentinels; turn order is DSL policy.
            state = { ...state, counters: { ...state.counters, priority: state.players[0]! } };
            const setupConfig = rawConfig as Record<string, GAPlayerSetup> | undefined;
            if (!setupConfig) return state; // no-deck construction (engine tests): no-op.

            let nonce = state.nonce;
            const nextMain = { ...state.fields.main_deck };
            const nextMaterial = { ...state.fields.material_deck };
            const nextHand = { ...state.fields.hand };
            const nextField = { ...state.fields.field };

            state.players.forEach(pid => {
                const lists = setupConfig[pid]?.decks;
                if (!lists) return;
                // Hydrate the raw decklists (setup input → card instances).
                const decks = hydrateDecks(getGrandArchiveDsl(), pid, lists);

                // Material deck: seat the level-0 champion on the field (its On
                // Enter draws the opening hand, below); the rest stay in the
                // material deck to be materialized later.
                const material = (decks.material ?? []).map(c => ({ ...c, owner: pid } as GACardInstance));
                const champ = material.find(c => {
                    const b = getCardBehavior(grandArchiveDsl, c);
                    return b.type === 'champion' && (b.level ?? 0) === 0;
                });
                nextMaterial[pid] = material.filter(c => c !== champ);
                if (champ) {
                    nextField[pid] = [
                        ...(nextField[pid] ?? []),
                        { ...champ, counters: { damage: 0, enlighten: 0, rested: false } },
                    ];
                }

                // Main deck: shuffle (threading the nonce so setup shuffles don't
                // collide with in-game randomness) and deal the opening seven.
                const main = (decks.main ?? []).map(c => ({ ...c, owner: pid } as GACardInstance));
                const result = shuffle(state.seed, nonce, main);
                nonce = result.nonce;
                nextHand[pid] = [...(nextHand[pid] ?? []), ...result.shuffled.slice(0, OPENING_HAND)];
                nextMain[pid] = result.shuffled.slice(OPENING_HAND);
            });

            return {
                ...state,
                nonce,
                fields: {
                    ...state.fields,
                    main_deck: nextMain,
                    material_deck: nextMaterial,
                    hand: nextHand,
                    field: nextField,
                },
            };
        },
        // GA has no pregame decisions, so this is immediately true — but the gate
        // stays declared for parity and future pregame effects.
        shouldAdvance: (state) => pendingChoice(state) === null,
    },

    initialTurnId: 'standard_turn',
    // First-turn skips (verified CR): the first player's first turn begins at
    // Main (skipping wake up → draw); the second player's begins at Draw. All
    // later turns are full.
    resolveTurn: (state, playerId) => {
        const isFirstTurn = state.turnState.playerTurnCounts[playerId] === 0;
        if (isFirstTurn) {
            return playerId === state.players[0]
                ? { turnId: 'standard_turn', startPhaseId: 'main' }
                : { turnId: 'standard_turn', startPhaseId: 'draw' };
        }
        return { turnId: 'standard_turn' };
    },

    // ── replaceAction — damage-prevention replacement effects ──────────────────
    // Generic dispatch over `kind: 'replacement'` effects (GA_REPLACEMENTS): each
    // prevention shield decides whether it replaces the pending DAMAGE_TARGET, first
    // match (by effect order) wins. No per-card conditionals — a prevention card is
    // just an ADD_EFFECT + its `prevention` config.
    replaceAction: (state, action) => resolveReplacements(GA_REPLACEMENTS, state, action),

    // ── onStateSettled — effect lifecycle + loss SBAs ──────────────────────────
    onStateSettled: (state, recentActions) => {
        // Sweep dangling effects, then SEQUENCE fired triggers onto the Effects Stack
        // (instead of resolving them inline): each becomes a triggered_ability object
        // the stack resolves one-at-a-time, which is the barrier that keeps
        // simultaneous same-controller draws from racing the deck top. APNAP order.
        const firings = collectTriggerFirings(grandArchiveDsl, state, recentActions, GA_LIFECYCLE);
        const actions: GameAction[] = [
            ...sweepEffects(grandArchiveDsl, state, GA_LIFECYCLE),
            ...sequenceTriggerFirings(state, firings),
        ];

        // Deferred recollection turn-based action: return ALL of the turn player's
        // memory to hand — but only AFTER any beginning-of-recollection abilities
        // have resolved (rules: they go on the stack first; Arcanist's Prism recycles
        // memory into the deck before it would be returned). The latch is armed on
        // phase entry; discharge it once the stack is clear, no choice is pending, and
        // nothing is firing onto the stack THIS settle (so an ability just triggered by
        // PHASE_ENTERED isn't skipped over). Without such an ability, this fires the
        // same settle as the phase entry — externally identical to the old behavior.
        const active = state.turnState.activePlayerId;
        if (active
            && state.turnState.phaseId === 'recollection'
            && state.counters.pending_recollection[active]
            && firings.length === 0
            && state.fields.stack.length === 0
            && state.fields.pending_choices.length === 0) {
            actions.push(
                ...recollectionReturnToHand(state, active),
                modifyCounter({ counterId: 'pending_recollection', playerId: active, operation: 'set', value: false }),
            );
        }

        // Ally death: an ally with damage ≥ its life dies. Emitted as the semantic
        // ALLY_DIED event (which moves it to the graveyard) so On-Death triggers have
        // an event to observe — they fire the settle after, look-back from the
        // graveyard. Champion death is a loss, below — never a graveyard move.
        for (const pid of state.players) {
            for (const unit of state.fields.field[pid] ?? []) {
                const behavior = getCardBehavior(grandArchiveDsl, unit);
                const life = effectiveAllyLife(state, unit);
                if (behavior.type !== 'ally' || life === undefined) continue;
                if (((unit.counters?.damage as number | undefined) ?? 0) >= life) {
                    // killerId = who dealt this ally's most recent damage (the lethal
                    // blow) — the On-Kill event's source (Lorraine, Blademaster's grant).
                    const killerId = unit.counters?.last_damager as string | undefined;
                    actions.push({ type: 'ALLY_DIED', payload: { entityId: unit.id, playerId: pid, ...(killerId ? { killerId } : {}) } });
                }
            }
        }

        // Weapon sacrifice: a weapon with zero durability counters is sacrificed
        // (banished — where Crux Knight counts them). No card triggers on it, so a
        // plain move suffices (unlike ally death's ALLY_DIED event).
        for (const pid of state.players) {
            for (const unit of state.fields.field[pid] ?? []) {
                if (isWeapon(getCardBehavior(grandArchiveDsl, unit))
                    && ((unit.counters?.durability as number | undefined) ?? 0) <= 0) {
                    actions.push(moveEntity({ entityId: unit.id, toField: 'banish', toPlayerId: pid }));
                }
            }
        }

        // Loss conditions (CR Ending-the-Game): a player loses when their
        // champion DIES (damage ≥ life) or they draw from an empty deck. Note
        // the ABSENCE of a champion is NOT a loss — you lose when it dies, not
        // when it's missing (it briefly leaves during leveling, and a no-deck
        // scaffold has none). The shared latch sets game_over/winner once.
        const survivors = state.players.filter(pid => {
            if (state.counters.decked[pid]) return false;
            const champ = championOf(state, pid);
            if (champ) {
                const life = calculateLife(champ);
                const damage = (champ.counters?.damage as number | undefined) ?? 0;
                if (life !== undefined && damage >= life) return false;
            }
            return true;
        });
        actions.push(...sweepGameOver(state, survivors));

        return actions;
    },
};

bindGrandArchiveDsl(grandArchiveDsl);

// ── Inline-choice lift (the MTG pattern) ──────────────────────────────────────
// A card that spawns a choice authors it inline under `choices: { <key>: … }`; this
// pass hoists each into a standalone `type: 'choice'` template keyed `<cardId>_<key>`
// (choiceTemplateId), so postChoice/SUBMIT_CHOICE can resolve it via dsl.cards. Card
// and choice ids share one namespace — a collision is an authoring bug, so we throw
// rather than silently clobber. Unlike MTG's leaner copy, GA also carries
// `modifiers`/`triggers` across, because a GA choice can host effect logic keyed on
// its own lifted id (e.g. the temporary buff Ornamental Greatsword grants an ally).
function liftInlineChoices(dsl: GADsl): void {
    const cards = dsl.cards!;
    for (const card of Object.values({ ...cards })) {
        if (!card.choices) continue;
        for (const [key, choice] of Object.entries(card.choices)) {
            const id = choiceTemplateId(card.id, key);
            if (cards[id]) {
                throw new Error(`Choice template '${id}' collides with an existing template (cards and choices share the namespace).`);
            }
            // Copy only the keys the author actually set — under exactOptionalPropertyTypes
            // a spread that carries a `key: undefined` value is not assignable to GACardDef.
            const lifted: GACardDef = { id, name: choice.name ?? `${card.name}: ${key}`, type: 'choice' };
            if (choice.concurrent !== undefined) lifted.concurrent = choice.concurrent;
            if (choice.validateAnswer !== undefined) lifted.validateAnswer = choice.validateAnswer;
            if (choice.resolveChoice !== undefined) lifted.resolveChoice = choice.resolveChoice;
            if (choice.enumerateAnswers !== undefined) lifted.enumerateAnswers = choice.enumerateAnswers;
            if (choice.modifiers !== undefined) lifted.modifiers = choice.modifiers;
            if (choice.triggers !== undefined) lifted.triggers = choice.triggers;
            if (choice.answerShape !== undefined) lifted.answerShape = choice.answerShape;
            cards[id] = lifted;
        }
    }
}
liftInlineChoices(grandArchiveDsl);

/** GENERIC choice-answer candidates (ADDED 2026-07-04, client adapter + bot):
 *  any `type: 'choice'` template WITHOUT an authored enumerateAnswers gets
 *  this fallback — a candidate soup that the shared SUBMIT_CHOICE enumerate
 *  filters through validateAnswer, so only legal answers surface:
 *    · {}                          — decline arms / empty answers
 *    · {cardId|target|allyId|unitId|weaponId: <id>} — single-id families over
 *      the chooser's zones + every field unit
 *    · {amount: 0..max}            — when the choice carries counters.max
 *    · {order: <identity>}         — when it carries counters.cards (a JSON
 *      list; identity permutation is always legal by the Totality Law)
 *  Wasteful but small (choices are rare, zones are small); a card wanting
 *  smarter offers authors its own enumerateAnswers, which wins. Without this
 *  fallback an offer-driven BOT deadlocks on any inline choice (hit live:
 *  creative_shock_discard).
 */
function genericChoiceAnswers(
    state: GameState<GACounters, GAFields, GACardDef, GAEntityDef>,
    choice: GACardInstance,
    chooserId: string
): unknown[] {
    const out: unknown[] = [{}];
    const ids = new Set<string>();
    for (const field of [state.fields.hand, state.fields.graveyard, state.fields.material_deck, state.fields.memory, state.fields.banish]) {
        for (const c of field[chooserId] ?? []) ids.add(c.id);
    }
    for (const pid of state.players) {
        for (const c of state.fields.field[pid] ?? []) ids.add(c.id);
    }
    for (const key of ['cardId', 'target', 'allyId', 'unitId', 'weaponId']) {
        for (const id of ids) out.push({ [key]: id });
    }
    const max = choice.counters?.max;
    if (typeof max === 'number' && Number.isInteger(max) && max >= 0 && max <= 30) {
        for (let n = 0; n <= max; n++) out.push({ amount: n });
    }
    const cards = choice.counters?.cards;
    if (typeof cards === 'string') {
        try {
            const identity = JSON.parse(cards) as unknown;
            if (Array.isArray(identity)) out.push({ order: identity });
        } catch { /* not a JSON list — skip the permutation family */ }
    }
    return out;
}
for (const def of Object.values(grandArchiveDsl.cards!)) {
    if (def.type === 'choice' && !def.enumerateAnswers) def.enumerateAnswers = genericChoiceAnswers;
}

// Declare each choice template's interaction shape (inert protocol-vocabulary
// data — clients render one widget per shape; conformance proves totality +
// honesty). See answerShapes.ts.
stampAnswerShapes(grandArchiveDsl);

/** Per-player Grand Archive setup input — createGameState's opaque
 *  setupConfig argument, handed straight to `onSetup` (it never rides the
 *  state). */
export interface GAPlayerSetup {
    /** Raw decklists ('main' + 'material' → template ids); onSetup hydrates,
     *  seats the level-0 champion, shuffles, and deals. */
    decks?: Record<string, string[]>;
}

/** May this template appear in a decklist at all? The lifted `choice`/`ability`
 *  templates (transient stack objects, not real cards) may not; every real GA
 *  card type may. Game knowledge, exported for deck builders/validators —
 *  mirrors `isDeckableMtgCard` / `isDeckableHearthstoneCard`. */
export function isDeckableGrandArchiveCard(def: GACardDef): boolean {
    return def.type !== 'choice' && def.type !== 'ability';
}

/** Material-deck membership: champions + regalia (weapons are regalia). */
function isMaterialCard(def: GACardDef): boolean {
    return def.type === 'champion' || def.type === 'regalia';
}

/** Main-deck membership: allies, actions, and attack cards. */
function isMainCard(def: GACardDef): boolean {
    return def.type === 'ally' || def.type === 'action' || def.type === 'attack';
}

/**
 * Deck-construction legality for one player's GA deck config — a plain module
 * export, not an engine hook (the engine has no deck concept; decks reach
 * onSetup as opaque setup input). GA decks are TWO separate lists:
 *   · material (`decks.material`): up to 12 champions/regalia, and EXACTLY one
 *     level-0 champion — onSetup seats it as the starting champion, so a deck
 *     without one (or with several) can't be hosted.
 *   · main (`decks.main`): at least 60 allies/actions/attacks.
 * Both cap at 4 copies of a card (composed from the shared `validateSingleDeck`
 * size/copy checker). Only deckable templates (no lifted choice/ability objects).
 *
 * GAP — element/class identity is NOT enforced. Real GA also requires every
 * deck card to share an element (or class) with one of your material champions,
 * or be element NORM. The card metadata carries `element`/`classes`, so the
 * structural half is derivable, but the champion-derived element IDENTITY of a
 * deck (which spans the whole material deck and shifts with leveling) isn't a
 * property the implemented pool tags exhaustively — so this validator enforces
 * what IS structurally derivable (types, sizes, copies, the level-0 champion)
 * and leaves element/class legality to a future pass rather than inventing
 * identity metadata. Both builtin starter decks (Lorraine, Rai) pass.
 *
 * Hosts that accept player-supplied decks call this at their boundary
 * (`buildGrandArchiveState({validateDecks:true})`); synthetic test decks skip it.
 */
export function validateGrandArchiveDeck(decks: Record<string, string[]>): true | string {
    const dsl = getGrandArchiveDsl();
    const material = validateSingleDeck(dsl, decks.material, {
        minSize: 1, maxSize: 12, maxCopies: 4,
        includable: isMaterialCard, deckLabel: 'Material deck',
    });
    if (material !== true) return material;

    const main = validateSingleDeck(dsl, decks.main, {
        minSize: 60, maxCopies: 4,
        includable: isMainCard, deckLabel: 'Main deck',
    });
    if (main !== true) return main;

    // Exactly one level-0 champion: onSetup seats it on the field (its "On Enter:
    // draw seven" is the opening hand). None ⇒ no starting champion; several ⇒
    // ambiguous seat.
    const level0 = (decks.material ?? []).filter(id => {
        const def = dsl.cards?.[id];
        return def?.type === 'champion' && (def.level ?? 0) === 0;
    });
    if (level0.length !== 1) {
        return `Material deck must contain exactly one level-0 champion (found ${level0.length}).`;
    }
    return true;
}

/**
 * The RAW (pre-settle) starting state for a Grand Archive match — what a match
 * HOST (src/session) feeds to its own `settleState` so it holds the true
 * pre/post pair for scrubbing per-seat setup journals. Mirrors
 * `buildHearthstoneState` / `buildMtgState`. `createGrandArchiveGame` is this
 * plus an immediate settle.
 */
export function buildGrandArchiveState(opts: {
    seed: string;
    decks: Record<string, { main: string[]; material: string[] }>;
    /** Enforce validateGrandArchiveDeck at this host boundary (throw on illegal)
     *  — hosts accepting player-supplied decks turn this on; tests use synthetic
     *  decks freely. */
    validateDecks?: boolean;
}): GameState<GACounters, GAFields, GACardDef, GAEntityDef> {
    const { seed, decks } = opts;
    const setupConfig: Record<string, GAPlayerSetup> = {};
    for (const [pid, d] of Object.entries(decks)) {
        if (opts.validateDecks) {
            const verdict = validateGrandArchiveDeck({ main: d.main, material: d.material });
            if (verdict !== true) throw new Error(`Illegal deck for ${pid}: ${verdict}`);
        }
        setupConfig[pid] = { decks: { main: d.main, material: d.material } };
    }
    return createGameState<GACounters, GAFields, GACardDef, GAEntityDef>(
        grandArchiveDsl, seed, Object.keys(decks).length, setupConfig,
    );
}

/**
 * Sets up a Grand Archive match: packages each player's two decklists (main +
 * material) as setup input — onSetup hydrates them, seats the level-0
 * champion, and deals opening hands — and returns the settled starting state
 * + setup delta. Mirror of createHearthstoneGame: `buildGrandArchiveState`
 * plus an immediate settle.
 */
export function createGrandArchiveGame(opts: {
    seed: string;
    decks: Record<string, { main: string[]; material: string[] }>;
}): SettleResult<GACounters, GAFields, GACardDef, GAEntityDef> {
    return settleState(grandArchiveDsl, buildGrandArchiveState(opts));
}
