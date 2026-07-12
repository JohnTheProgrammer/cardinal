// ─── Match-session protocol ──────────────────────────────────────────────────
// The contract between a match HOST (this repo's LocalMatchSession, a future
// worker or socket server) and a CLIENT (a UI, a bot harness, a spectator).
// Everything a seat receives is JSON-safe data derived from playerView /
// playerDelta — full truth never crosses this boundary. A client written
// against these types works unchanged over any transport.

import type { GameAction, GameState, PlayerViewOf } from '../engine/types.js';

/**
 * One settled dispatch as seen by one seat. `delta` is the playerDelta-scrubbed
 * journal (same length/order as the true journal — entries are blanked, never
 * dropped) and `view` is the playerView-redacted state after the step.
 */
export interface SeatUpdate<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    kind: 'update';
    /** The root action that caused this step — a public announcement by design. */
    cause: GameAction;
    delta: GameAction[];
    view: PlayerViewOf<TCounters, TFields, TCardDef, TEntityDef>;
    /**
     * Every action this seat may legally submit in `view`'s state (the host's
     * `availableActions`). Empty when it isn't this seat's move. Clients build
     * affordances from THIS list — it is the host's answer, computed on full
     * truth, so a client never needs to re-derive game rules to know what it
     * may do.
     */
    actions: GameAction[];
    /** Whether THIS seat's last root action qualifies for a consent-free LOCAL
     *  UNDO right now (LocalMatchSession.canLocalUndo — batch 9 K: lets the
     *  client label its button UNDO vs REQUEST TAKEBACK before the click). */
    undoable?: boolean;
}

/** A rejected submit. Sent only to the seat that submitted; state is unchanged. */
export interface SeatError {
    kind: 'error';
    action: GameAction;
    message: string;
}

export type SeatEvent<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> = SeatUpdate<TCounters, TFields, TCardDef, TEntityDef> | SeatError;

/**
 * A player's handle on a running match. This is the entire client-facing
 * surface: current redacted view, redacted history, submit, a legality
 * oracle, and an event stream.
 */
export interface SeatHandle<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    readonly playerId: string;
    /** Redacted current state (fresh projection each call). */
    view(): PlayerViewOf<TCounters, TFields, TCardDef, TEntityDef>;
    /** Every action this seat may legally submit right now (see SeatUpdate.actions). */
    actions(): GameAction[];
    /**
     * Submit an intent. Outcomes arrive as events: an `update` to every seat
     * when it resolves, or an `error` to this seat only when the engine
     * rejects it. Fire-and-forget by design — over a wire there is no
     * synchronous result.
     */
    submit(action: GameAction): void;
    /**
     * Legality oracle: null when the action would be accepted right now, else
     * the engine's rejection reason. The local host answers exactly (free
     * dry-run dispatch); a remote transport may round-trip or approximate —
     * the engine re-validates every submit regardless, so a stale answer can
     * never corrupt a match.
     */
    probe(action: GameAction): string | null;
    /** Subscribe to this seat's events; returns an unsubscribe function.
     *  Events are not replayed — subscribe before submitting, and take the
     *  starting state from `view()`. */
    onEvent(cb: (e: SeatEvent<TCounters, TFields, TCardDef, TEntityDef>) => void): () => void;
}

/** A running match: the seats and nothing else. Hosts implement this. */
export interface MatchSession<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    readonly players: string[];
    seat(playerId: string): SeatHandle<TCounters, TFields, TCardDef, TEntityDef>;
}

/**
 * A host-side policy driving one seat (a bot). Called whenever the match
 * settles; return the bot's next intent, or null when it has nothing to do
 * (not its turn, no pending choice of its own). Runs against FULL state —
 * bots are part of the host, on the truth side of the redaction boundary.
 */
export type BotDriver<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> = (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, playerId: string) => GameAction | null;
