import { GameDefinition, GameState, GameAction, PlayerViewOf, HiddenEntityStub, FieldVisibility, FieldDefinition, Effect, EntityVisibility, EntityLayer, HydratedEntity } from './types.js';
import { findEntity } from './utility.js';
import { engineActionRegistry, actionExecuted } from './actions.js';

// ─── Canonical visibility helpers ────────────────────────────────────────────
// The common cases, named — author `visibility: visibleToOwner`, not a lambda.
// (A future description format compiles these names; bespoke rules like
// Hanabi's everyone-but-the-owner stay expressible as one-line functions.)

/** Everyone sees the contents — battlefield, stack, graveyard. (Also the
 *  default when `visibility` is absent; write it only for emphasis.) */
export const visibleToAll: FieldVisibility = (players) => players;

/** Each partition is visible to its own player only — a hand, a secret zone.
 *  On a global field (no owner) this degrades to nobody; validateDsl flags it. */
export const visibleToOwner: FieldVisibility = (_players, ownerId) => (ownerId ? [ownerId] : []);

/** Nobody sees the contents, the owner included — a library: you know your
 *  decklist, not your deck order. Sight goes through REVEAL_ENTITY only. */
export const visibleToNone: FieldVisibility = () => [];

/**
 * The one stub every hidden entity becomes. Deliberately a single shared,
 * id-less object: an array of N stubs communicates exactly "N entities are
 * here" and nothing else — zone sizes stay public (a hand of 7 is public
 * information), while the instance-id↔identity join is severed (no id to
 * cross-reference against deltas or past views).
 */
const HIDDEN_STUB: HiddenEntityStub = Object.freeze({ id: '', entityId: '', hidden: true }) as HiddenEntityStub;

/**
 * Project a LAYERED entity (one for which the DSL's `presentationLayers` hook
 * returned layers) down to what `viewerId` may see. The ACTIVE layer is the
 * resolved gameplay outcome — viewer-independent, so its snapshot becomes the
 * projected entity's top-level identity for EVERYONE. Hidden layers ride only
 * where their `visibility` admits the viewer. Crucially the projected entity is
 * BUILT FRESH from `id` + `counters` + the active snapshot — the raw entity's
 * own identity fields (a hydrated card spreads its whole def: real `entityId`,
 * `name`, `types`, `art`, …) are NEVER spread through, so a non-owner receives
 * the public shell and nothing that identifies the card beneath it.
 */
function projectLayered(
    entity: { id: string; counters?: Record<string, unknown> },
    layers: EntityLayer[],
    viewerId: string
): Record<string, unknown> {
    const visible = layers.filter(l => !l.visibility || l.visibility.includes(viewerId));
    const active = layers.find(l => l.tag === 'active');
    return {
        id: entity.id,
        ...(entity.counters !== undefined ? { counters: entity.counters } : {}),
        ...(active ? active.snapshot : {}),
        layers: visible,
    };
}

// ─── Shared visibility predicates ────────────────────────────────────────────
// One rulebook for both projections (playerView over state, playerDelta over
// the journal) — a divergence between them would BE a leak.

/** Entity ids currently revealed to this viewer. */
function revealedTo(state: GameState<any, any, any, any>, viewerId: string): Set<string> {
    return new Set(
        (state.reveals ?? [])
            .filter(r => r.toPlayers === 'all' || r.toPlayers.includes(viewerId))
            .map(r => r.entityId)
    );
}

/** May the viewer see the contents of this field('s `ownerId` partition)? */
function fieldSeenBy(
    fieldDef: FieldDefinition | undefined,
    players: string[],
    ownerId: string | null,
    viewerId: string
): boolean {
    return !fieldDef?.visibility || fieldDef.visibility(players, ownerId).includes(viewerId);
}

/** The effective base sight of one entity for one viewer: its own visibility
 *  override (the explicit list of player ids who may see it) if it declares
 *  one, otherwise its field default. Reveals are the caller's concern (they
 *  punch open on top of this). */
function entityBaseSeenBy(
    entity: { visibility?: EntityVisibility },
    fieldDef: FieldDefinition | undefined,
    players: string[],
    ownerId: string | null,
    viewerId: string
): boolean {
    return entity.visibility !== undefined
        ? entity.visibility.includes(viewerId)
        : fieldSeenBy(fieldDef, players, ownerId, viewerId);
}

/** May the viewer see this entity, wherever it currently sits? True when its
 *  field is visible to them or it's revealed to them; also true for ids the
 *  state can't locate (nothing to protect). Evaluated against a SPECIFIC state
 *  — during delta replay that's the state at that action's moment, which is
 *  what makes mid-batch visibility flips (a draw) come out right. */
export function entityVisibleTo<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    viewerId: string,
    entityId: string
): boolean {
    if (revealedTo(state, viewerId).has(entityId)) return true;
    const loc = findEntity(state, entityId);
    if (!loc) return true;
    const fieldDef = dsl.fields.find(f => f.id === loc.fieldName);
    return entityBaseSeenBy(
        loc.entity as { visibility?: EntityVisibility },
        fieldDef, state.players, loc.playerId ?? null, viewerId
    );
}

/**
 * PROJECT the full game state down to what `viewerId` may see. A pure,
 * read-only derivation — dispatch is untouched and keeps returning full truth;
 * the host calls this per player before sending state out. Never hand a raw
 * GameState to an untrusted client: beyond hidden zones, it carries the seed
 * and nonce, which are sufficient to re-run the setup shuffle and reconstruct
 * every library.
 *
 * Redaction rules, in order:
 *  1. `seed` and `nonce` are stripped entirely (the entropy source is the
 *     master leak — with it a client re-runs the setup shuffle). Setup input
 *     never rides the state at all (onSetup receives it as an argument), so
 *     there is nothing else to strip.
 *  2. Each field is filtered by its declared `visibility` function (absent →
 *     public): the viewer sees a partition's contents iff
 *     `visibility(players, ownerId)` includes them. Unseen entities become
 *     count-preserving HIDDEN_STUBs, never omitted.
 *  3. The reveals store punches per-entity exceptions back OPEN (a revealed
 *     card shows through any field visibility).
 *  4. Effects whose source entity the viewer cannot see are omitted — an
 *     effect row names its sourceTemplateId, which would otherwise leak the
 *     identity of a hidden card (e.g. a face-down secret's registered
 *     trigger).
 */
export function playerView<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    viewerId: string
): PlayerViewOf<TCounters, TFields, TCardDef, TEntityDef> {
    const revealedToViewer = revealedTo(state, viewerId);
    // Per-ENTITY projection: an entity shows through iff it's revealed to the
    // viewer OR its base sight (own visibility override, else field default)
    // includes them; otherwise a count-preserving stub. Doing this per entity
    // (not per partition) is what lets a single FACE-DOWN card hide inside an
    // otherwise-public field — the field stays visible, the entity does not.
    const project = (arr: { id: string; visibility?: EntityVisibility }[] | undefined, fieldDef: FieldDefinition, ownerId: string | null) =>
        (arr ?? []).map(e => {
            // Layered presentation (face-down permanents, …): when the DSL
            // supplies layers for this entity, ship the viewer-visible ones as a
            // reshaped shell — this REPLACES the binary full-entity/stub choice
            // for that one entity. Entities the hook passes on (returns
            // undefined for) fall through to today's projection unchanged.
            const layers = dsl.presentationLayers?.(state, e as HydratedEntity<TCardDef>);
            if (layers) return projectLayered(e as { id: string; counters?: Record<string, unknown> }, layers, viewerId);
            return (revealedToViewer.has(e.id) || entityBaseSeenBy(e, fieldDef, state.players, ownerId, viewerId)) ? e : HIDDEN_STUB;
        });

    const fields: Record<string, unknown> = {};
    for (const fieldDef of dsl.fields) {
        const container = (state.fields as Record<string, any>)[fieldDef.id];
        if (fieldDef.perPlayer) {
            const next: Record<string, unknown> = {};
            for (const pid of Object.keys(container ?? {})) {
                next[pid] = project(container[pid], fieldDef, pid);
            }
            fields[fieldDef.id] = next;
        } else {
            fields[fieldDef.id] = project(container, fieldDef, null);
        }
    }

    // Effect rows are filtered by their SOURCE's visibility (the row's
    // sourceTemplateId names the card) — a missing source (global/system
    // effects) stays.
    const canSeeEntity = (entityId: string): boolean => entityVisibleTo(dsl, state, viewerId, entityId);

    const view: PlayerViewOf<TCounters, TFields, TCardDef, TEntityDef> = {
        viewerId,
        players: state.players,
        counters: state.counters,
        fields: fields as TFields,
        turnState: state.turnState,
    };
    if (state.effects !== undefined) {
        view.effects = state.effects.filter(e => canSeeEntity(e.sourceInstanceId));
    }
    if (state.reveals !== undefined) {
        // A reveal record addressed to OTHERS still tells the viewer which
        // hidden entity someone else got to see — filter to the viewer's own.
        view.reveals = state.reveals.filter(r => r.toPlayers === 'all' || r.toPlayers.includes(viewerId));
    }
    return view;
}

// ─── playerDelta: the journal, projected per viewer ──────────────────────────

/**
 * PROJECT a dispatch delta down to what `viewerId` may see — the journal
 * counterpart of playerView, and like it a pure function: no alias maps, no
 * host-side state. Replays the delta over `previousState` (folding only the
 * engine-registry entries, the sole actions that mutate state — DSL actions
 * and event markers just spawn them) so each entry is judged by the visibility
 * rules AT ITS OWN MOMENT: a drawn card's move is blanked for the opponent but
 * kept for its owner, because the destination hand is owner-visible; a reveal
 * earlier in the batch opens sight for everything after it.
 *
 * Entries are SCRUBBED, never dropped — output index i corresponds to input
 * index i, so `meta.replacesActionIndex` cross-references stay valid and the
 * journal's shape (what happened, in what order) remains public even where its
 * contents are not. Scrubbing blanks identifying payload parts (`entityId` →
 * '', placed entities → stubs) while keeping the
 * observable traffic (an action of this type touched those zones) — the same
 * information a player at a physical table gets watching card backs move.
 *
 * Known pass-throughs (documented, deliberate): DSL game-action payloads
 * (root actions are public announcements by nature — casting, passing,
 * submitting a choice), MODIFY_COUNTER (counters carry no visibility yet),
 * GENERATE_RANDOM (its consequences are scrubbed as ordinary actions), and
 * `meta.fizzled` reason strings.
 */
export function playerDelta<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    previousState: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    delta: GameAction[],
    viewerId: string
): GameAction[] {
    let current = previousState;
    const out: GameAction[] = [];
    for (const action of delta) {
        out.push(scrubAction(dsl, current, action, viewerId));
        // Advance the replay AFTER judging the entry: an action is scrubbed by
        // the world it fired in. Non-executed entries (replaced/fizzled) never
        // changed state, so they don't advance it either.
        if (actionExecuted(action)) {
            const reducer = engineActionRegistry[action.type];
            if (reducer) current = reducer(current, action, dsl, () => {});
        }
    }
    return out;
}

/** Per-action-type payload scrubbing. Anything not listed passes through. */
function scrubAction<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
>(
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>,
    state: GameState<TCounters, TFields, TCardDef, TEntityDef>,
    action: GameAction,
    viewerId: string
): GameAction {
    const p = action.payload as Record<string, any> | undefined;
    if (!p) return action;
    const seen = (id: string) => entityVisibleTo(dsl, state, viewerId, id);

    switch (action.type) {
        case 'MOVE_ENTITY': {
            // Visible if the viewer may see EITHER end: the entity where it
            // sits now (source field / reveals), or the destination (a draw:
            // hidden deck → owner-visible hand ⇒ the owner sees which card, the
            // opponent sees only that a card moved). The destination check
            // honors the moving entity's OWN visibility override, so a
            // face-down card landing in a public zone (a foretold card into
            // exile) stays hidden from opponents there.
            if (seen(p.entityId)) return action;
            const destDef = dsl.fields.find(f => f.id === p.toField);
            const destOwner = destDef?.perPlayer
                ? (p.toPlayerId ?? findEntity(state, p.entityId)?.playerId ?? state.turnState.activePlayerId ?? null)
                : null;
            const moving = findEntity(state, p.entityId)?.entity as { visibility?: EntityVisibility } | undefined;
            const destSeen = moving
                ? entityBaseSeenBy(moving, destDef, state.players, destOwner, viewerId)
                : fieldSeenBy(destDef, state.players, destOwner, viewerId);
            if (destSeen) return action;
            return { ...action, payload: { ...p, entityId: '' } };
        }
        case 'PLACE_ENTITY': {
            const destDef = dsl.fields.find(f => f.id === p.toField);
            const destOwner = destDef?.perPlayer
                ? (p.toPlayerId ?? state.turnState.activePlayerId ?? null)
                : null;
            // The placed entity may itself be face down (a manifested token) —
            // honor its override, not just the destination field's default.
            const placed = p.entity as { visibility?: EntityVisibility } | undefined;
            const placedSeen = placed
                ? entityBaseSeenBy(placed, destDef, state.players, destOwner, viewerId)
                : fieldSeenBy(destDef, state.players, destOwner, viewerId);
            if (placedSeen) return action;
            return { ...action, payload: { ...p, entity: HIDDEN_STUB } };
        }
        case 'REMOVE_ENTITY':
            return seen(p.entityId) ? action : { ...action, payload: { ...p, entityId: '' } };
        case 'SET_ENTITY_VISIBILITY':
            // "An entity turned face down/up" is public traffic; the WHICH is
            // not, when the viewer can't currently see it (a card foretold from
            // hand). Blank the id, keep the visibility tag.
            return seen(p.entityId)
                ? action
                : { ...action, payload: { entityId: '', visibility: p.visibility } };
        case 'MODIFY_ENTITY_COUNTER':
            // Key and operation stay (the traffic); the id and the value go
            // (the value can itself be identifying — persisted targets etc.).
            return seen(p.entityId)
                ? action
                : { ...action, payload: { entityId: '', counterKey: p.counterKey, operation: p.operation, value: '' } };
        case 'ADD_EFFECT':
            return seen((p.effect as Effect).sourceInstanceId)
                ? action
                : { ...action, payload: { hidden: true } };
        case 'REMOVE_EFFECT':
        case 'SET_EFFECT_ORDER': {
            // The instanceId can encode its source (`prowess_buff_<id>_…`);
            // judge by the still-registered effect's source.
            const effect = state.effects?.find(e => e.instanceId === p.instanceId);
            return !effect || seen(effect.sourceInstanceId)
                ? action
                : { ...action, payload: { hidden: true } };
        }
        case 'REVEAL_ENTITY': {
            const included = p.toPlayers === 'all' || (p.toPlayers as string[]).includes(viewerId);
            if (included || !p.entityIds) return action; // positional form names no ids
            return { ...action, payload: { ...p, entityIds: [] } };
        }
        case 'CONCEAL_ENTITY': {
            const ids = (p.entityIds as string[]).filter(seen);
            return ids.length === (p.entityIds as string[]).length
                ? action
                : { ...action, payload: { ...p, entityIds: ids } };
        }
        default: {
            // DSL root actions are public by default; a SECRET one (foretell)
            // opts into redaction via its definition's redactDelta hook.
            const def = dsl.gameActions[action.type];
            if (def?.redactDelta) {
                return def.redactDelta(action, (id) => entityVisibleTo(dsl, state, viewerId, id));
            }
            return action;
        }
    }
}
