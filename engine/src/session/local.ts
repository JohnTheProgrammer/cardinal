// ─── LocalMatchSession: the in-process reference host ────────────────────────
// Owns full truth (state, seed, bots) and hands every seat only what
// playerView / playerDelta say it may see. Every outbound event is JSON
// round-tripped, so nothing that wouldn't survive a wire — functions,
// undefined, prototypes — can leak into a client even in-process. A socket
// host is this class with the emit loop replaced by a send().

import type {
    GameAction,
    GameDefinition,
    GameState,
} from '../engine/types.js';
import { availableActions, dispatch, settleState, playerView, playerDelta } from '../engine/index.js';
import { deepFreeze } from '../engine/utility.js';
import type { BotDriver, MatchSession, SeatEvent, SeatHandle } from './types.js';

export interface LocalSessionConfig<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
> {
    dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>;
    /**
     * The RAW pre-settle state from a game-specific factory (e.g.
     * `buildHearthstoneState`). The host runs `settleState` itself so it holds
     * the true pre/post pair the per-seat setup journal is scrubbed against.
     */
    initialState: GameState<TCounters, TFields, TCardDef, TEntityDef>;
    /** Host-driven seats: playerId → policy. Bots see full truth by design. */
    bots?: Record<string, BotDriver<TCounters, TFields, TCardDef, TEntityDef>>;
    /** Backstop on consecutive bot actions per drain (default 200). */
    maxBotActions?: number;
    /**
     * Consent takeback (lichess-style): when true, `takeback(seat)` may rewind
     * the host to before that seat's last root action by DETERMINISTIC REPLAY.
     * Off by default so existing sessions/tests are unaffected; a lobby turns it
     * on. The CONSENT handshake is the caller's job (the server) — this flag only
     * enables the rewind mechanism itself.
     */
    allowTakebacks?: boolean;
    /**
     * Root action types NEVER locally undoable (see `localUndo`) even when
     * their journal is neutral — game-supplied policy, e.g. MTG's
     * EXCHANGE_PRIORITY: a bare priority pass only flips a counter, but
     * un-passing would retract the strategic statement "no responses".
     */
    localUndoExclude?: Set<string>;
}

export class LocalMatchSession<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef extends { id: string },
    TEntityDef extends { id: string }
> implements MatchSession<TCounters, TFields, TCardDef, TEntityDef>
{
    readonly players: string[];

    private dsl: GameDefinition<TCounters, TFields, TCardDef, TEntityDef>;
    private state: GameState<TCounters, TFields, TCardDef, TEntityDef>;
    private bots: Record<string, BotDriver<TCounters, TFields, TCardDef, TEntityDef>>;
    private maxBotActions: number;
    private allowTakebacks: boolean;
    private localUndoExclude: Set<string>;
    private listeners = new Map<string, Set<(e: SeatEvent<TCounters, TFields, TCardDef, TEntityDef>) => void>>();
    private draining = false;
    // Debug undo: pre-submit snapshots. States are immutable (deep-frozen),
    // so these are plain references — zero copy cost.
    private undoStack: GameState<TCounters, TFields, TCardDef, TEntityDef>[] = [];
    // Consent takeback: the SETTLED state before any root action ran (the replay
    // root) plus the ordered log of every root action applied since — seat
    // submits AND bot moves. A takeback rebuilds state by re-dispatching the log
    // minus the requester's last action (and everything after it). The engine is
    // pure/deterministic, so replay(base, log) reproduces the exact live state.
    private replayBase!: GameState<TCounters, TFields, TCardDef, TEntityDef>;
    private log: { seat: string; action: GameAction }[] = [];

    constructor(cfg: LocalSessionConfig<TCounters, TFields, TCardDef, TEntityDef>) {
        this.dsl = cfg.dsl;
        this.bots = cfg.bots ?? {};
        this.maxBotActions = cfg.maxBotActions ?? 200;
        this.allowTakebacks = cfg.allowTakebacks ?? false;
        this.localUndoExclude = cfg.localUndoExclude ?? new Set();

        const settled = settleState(this.dsl, cfg.initialState);
        this.state = settled.state;
        // The replay root for takebacks: the settled state before ANY root action
        // (captured before the opening bot drain, whose moves the log records).
        this.replayBase = settled.state;
        this.players = settled.state.players;
        for (const pid of this.players) this.listeners.set(pid, new Set());

        // bots act on anything already open (e.g. a concurrent mulligan)
        this.drainBots();
    }

    seat(playerId: string): SeatHandle<TCounters, TFields, TCardDef, TEntityDef> {
        if (!this.players.includes(playerId)) {
            throw new Error(`No such seat: '${playerId}' (players: ${this.players.join(', ')})`);
        }
        return {
            playerId,
            view: () => this.wire(playerView(this.dsl, this.state, playerId)),
            actions: () => this.wire(availableActions(this.dsl, this.state, playerId)),
            submit: (action: GameAction) => this.submit(playerId, action),
            probe: (action: GameAction) => {
                const res = dispatch(this.dsl, this.state, action);
                return res.error ?? null;
            },
            onEvent: cb => {
                const set = this.listeners.get(playerId)!;
                set.add(cb);
                return () => set.delete(cb);
            },
        };
    }

    // ─── debug hooks (local harnesses only) ─────────────────────────────────
    // Undo and direct state editing for debug clients. They live on the HOST
    // side of the redaction boundary — seats still only ever receive
    // playerView/playerDelta output. A remote host would expose these as
    // admin endpoints, never as seat capabilities.

    /** How many seat-submitted actions can be undone. */
    get undoDepth(): number {
        return this.undoStack.length;
    }

    /**
     * Revert to the state before the last seat-submitted action (bot
     * responses that followed it are rolled back with it — they were
     * consequences). Emits a normal update (cause DEBUG_UNDO, empty delta)
     * so every seat re-syncs. Returns false when there is nothing to undo.
     */
    debugUndo(): boolean {
        const prev = this.undoStack.pop();
        if (!prev) return false;
        // Keep the takeback replay log consistent: an undo snapshot was taken
        // before a seat submit, so drop the log tail back to (and including) the
        // most recent human-seat root — the same seat action this snapshot
        // rolls back, plus any bot responses that followed it.
        for (let i = this.log.length - 1; i >= 0; i--) {
            if (!(this.log[i]!.seat in this.bots)) { this.log.length = i; break; }
        }
        this.commit({ type: 'DEBUG_UNDO', payload: {} }, this.state, prev, []);
        // no drainBots: the snapshot was taken at a quiescent, seat-to-move state
        return true;
    }

    /** Full unredacted truth, wire-cloned — inspection only. */
    debugTruth(): GameState<TCounters, TFields, TCardDef, TEntityDef> {
        return this.wire(this.state);
    }

    // ─── consent takeback (netplay "undo") ──────────────────────────────────
    // The rewind half of the lichess-style takeback. The consent handshake is the
    // host driver's job (the server): it asks the opponent, and only on ACCEPT
    // calls this. Enabled per-session by `allowTakebacks`; the CONSENT rule also
    // covers the hidden-information caveat for v1 (rewinding an action that
    // revealed hidden info is allowed only because the opponent agreed to it).

    /** Whether this session permits takebacks at all (lobby toggle). */
    get takebacksAllowed(): boolean {
        return this.allowTakebacks;
    }

    /** True when `seat` has a root action on the log that a takeback could rewind
     *  to — the gate for offering the button. */
    canTakeback(seat: string): boolean {
        return this.allowTakebacks && this.log.some(e => e.seat === seat);
    }

    /**
     * Rewind to just before `requester`'s last root action by DETERMINISTIC
     * REPLAY: rebuild from the settled replay base, re-dispatching the action log
     * minus that action and everything after it (the requester's own later moves
     * and the opponent's responses are consequences that unwind with it). The
     * rewound state flows to every seat through the normal playerView/playerDelta
     * path (a full view resync — the delta is empty, the board is authoritative),
     * so no seat ever receives unredacted state. Returns the action that was
     * rewound (for a toast/log line) or null when there is nothing to take back.
     *
     * Determinism is the correctness proof: state after this === state from a
     * fresh replay of the same trimmed log (the session test asserts exactly
     * that). NOTE: mixing debug tools (debugMutate) with takeback in one session
     * is unsupported — a mutate is not replayable. Netplay sessions expose
     * neither debug tool to seats, so the two never coexist over the wire.
     */
    takeback(requester: string): GameAction | null {
        if (!this.allowTakebacks) return null;
        let idx = -1;
        for (let i = this.log.length - 1; i >= 0; i--) {
            if (this.log[i]!.seat === requester) { idx = i; break; }
        }
        if (idx < 0) return null;
        const rewound = this.log[idx]!.action;
        const trimmed = this.log.slice(0, idx);

        // Deterministic replay of the trimmed log from the settled base.
        let state = this.replayBase;
        const undo: GameState<TCounters, TFields, TCardDef, TEntityDef>[] = [];
        for (const entry of trimmed) {
            const res = dispatch(this.dsl, state, entry.action);
            if (res.error) {
                // The log is a sequence that already applied cleanly once; a
                // divergence here is a host bug (non-determinism) — fail loud.
                throw new Error(`Takeback replay diverged at ${entry.action.type}: ${res.error}`);
            }
            undo.push(res.previousState);
            state = res.state;
        }

        const prev = this.state;
        this.log = trimmed;
        this.undoStack = undo;
        this.commit(
            { type: 'TAKEBACK', payload: { requester, action: rewound } } as unknown as GameAction,
            prev, state, [],
        );
        // No drainBots: the rewind target is a `requester`-to-move state (they
        // submitted from it), so no host-driven seat has a move to make.
        return rewound;
    }

    // ─── local legal undo (Arena-style: no consent, no lobby toggle) ─────────
    // A seat may INSTANTLY undo its own most recent root action when that
    // action was information-neutral and consequence-free — the canonical case
    // is untapping a land tapped for mana that hasn't been spent (the
    // 2026-07-10 dogfood find). Unlike consent takeback this needs no
    // `allowTakebacks`: an action whose journal every seat saw in full, that
    // moved no entity, consumed no randomness, and that no later root action
    // built on, has no observable consequence to retract.

    /** Engine PRIMITIVES a locally-undoable journal may contain: raw counter
     *  writes only. Every other primitive (zone moves, entity placement or
     *  removal, effects, randomness, visibility, ordering) is a consequence or
     *  an information event. DSL-DEFINED entries (the root itself, semantic
     *  markers like MTG's BECAME_TAPPED) are pure nodes — anything they DID
     *  appears as further primitive entries in the same journal — so they
     *  pass. An unrecognized primitive fails CLOSED. */
    private static readonly LOCAL_UNDO_PRIMITIVES = new Set(['MODIFY_COUNTER', 'MODIFY_ENTITY_COUNTER']);

    /** True when `seat`'s last root action qualifies for a consent-free undo —
     *  the gate for resolving a takeback request instantly. */
    canLocalUndo(seat: string): boolean {
        return this.localUndoTarget(seat) !== null;
    }

    /**
     * Undo `requester`'s last root action iff it is provably neutral (see
     * `localUndoTarget`). Restores the exact pre-action state (the submit
     * snapshot — no replay needed) and streams it to every seat through the
     * normal redacted path. Returns the undone action, or null when the last
     * action does not qualify (callers then fall back to consent takeback).
     */
    localUndo(requester: string): GameAction | null {
        const target = this.localUndoTarget(requester);
        if (target === null) return null;
        this.log.pop();
        this.undoStack.pop();
        const prev = this.state;
        this.commit(
            { type: 'LOCAL_UNDO', payload: { requester, action: target.action } } as unknown as GameAction,
            prev, target.pre, [],
        );
        // No drainBots: the restored state is the same requester-to-move state
        // the action was originally submitted from.
        return target.action;
    }

    /**
     * The neutrality proof. `seat`'s last root action qualifies iff:
     *   1. it is the LAST root action overall (no seat or bot built on it);
     *   2. its type is not game-vetoed (`localUndoExclude` — e.g. a priority
     *      pass, whose journal is neutral but whose MEANING is not);
     *   3. its journal contains only raw counter writes (plus pure DSL nodes);
     *   4. it consumed no randomness (nonce unchanged);
     *   5. it was information-neutral: every seat's playerDelta of it equals
     *      the true journal (nothing was redacted from anyone);
     *   6. re-dispatching it from the submit snapshot reproduces the LIVE
     *      state byte-for-byte (alignment guard — a debug edit or any drift
     *      disqualifies rather than restoring a stale world).
     * The re-dispatch is cheap (one dispatch on demand) and deterministic, so
     * the journal inspected here is exactly the journal that ran.
     */
    private localUndoTarget(seat: string): { pre: GameState<TCounters, TFields, TCardDef, TEntityDef>; action: GameAction } | null {
        const last = this.log[this.log.length - 1];
        if (!last || last.seat !== seat || seat in this.bots) return null;
        if (this.localUndoExclude.has(last.action.type)) return null;
        const pre = this.undoStack[this.undoStack.length - 1];
        if (!pre) return null;
        const res = dispatch(this.dsl, pre, last.action);
        if (res.error) return null;
        if (res.state.nonce !== pre.nonce) return null;
        if ((res.state.counters as { game_over?: unknown }).game_over) return null;
        const dslActions = this.dsl.gameActions ?? {};
        for (const entry of res.delta) {
            if (LocalMatchSession.LOCAL_UNDO_PRIMITIVES.has(entry.type)) continue;
            if (entry.type in dslActions) continue; // pure node — effects are journaled separately
            return null;
        }
        const trueJson = JSON.stringify(res.delta);
        for (const pid of this.players) {
            if (JSON.stringify(playerDelta(this.dsl, pre, res.delta, pid)) !== trueJson) return null;
        }
        if (JSON.stringify(res.state) !== JSON.stringify(this.state)) return null;
        return { pre, action: last.action };
    }

    /**
     * Directly edit the live state: `edit` receives a mutable JSON clone of
     * full truth and mutates it in place. NO rules processing runs — no
     * triggers, no state-based checks, no phase hooks. What you write is
     * what the next dispatch resumes enforcement from. The pre-edit state is
     * pushed on the undo stack, so a bad edit is one debugUndo away.
     */
    debugMutate(edit: (draft: GameState<TCounters, TFields, TCardDef, TEntityDef>) => void): void {
        const draft = this.wire(this.state);
        edit(draft);
        this.pushUndo(this.state);
        this.commit({ type: 'DEBUG_STATE_EDIT', payload: {} }, this.state, deepFreeze(draft), []);
        this.drainBots(); // an edit may hand a bot the move; never leave the host stuck
    }

    // ─── internals ──────────────────────────────────────────────────────────

    private pushUndo(state: GameState<TCounters, TFields, TCardDef, TEntityDef>): void {
        this.undoStack.push(state);
        if (this.undoStack.length > 200) this.undoStack.shift();
    }

    private submit(seatId: string, action: GameAction): void {
        const res = dispatch(this.dsl, this.state, action);
        if (res.error) {
            this.emitTo(seatId, { kind: 'error', action, message: res.error });
            return;
        }
        this.pushUndo(res.previousState);
        this.log.push({ seat: seatId, action });
        this.commit(action, res.previousState, res.state, res.delta);
        this.drainBots();
    }

    private commit(
        cause: GameAction,
        prev: GameState<TCounters, TFields, TCardDef, TEntityDef>,
        next: GameState<TCounters, TFields, TCardDef, TEntityDef>,
        delta: GameAction[]
    ): void {
        this.state = next;
        for (const pid of this.players) {
            this.emitTo(pid, {
                kind: 'update',
                cause,
                delta: playerDelta(this.dsl, prev, delta, pid),
                view: playerView(this.dsl, next, pid),
                actions: availableActions(this.dsl, next, pid),
                // batch 9 K: the seat's button can say UNDO when the undo is free
                undoable: this.canLocalUndo(pid),
            });
        }
    }

    /** Let host-driven seats act until none of them has a move. */
    private drainBots(): void {
        if (this.draining) return; // submit() inside the loop must not recurse
        this.draining = true;
        try {
            for (let guard = 0; guard < this.maxBotActions; guard++) {
                const acted = this.players.some(pid => {
                    const driver = this.bots[pid];
                    if (!driver) return false;
                    const action = driver(this.state, pid);
                    if (!action) return false;
                    const res = dispatch(this.dsl, this.state, action);
                    if (res.error) {
                        // a policy that proposes illegal moves is a host bug —
                        // surface loudly rather than spinning
                        throw new Error(`Bot '${pid}' proposed an illegal action ${action.type}: ${res.error}`);
                    }
                    this.log.push({ seat: pid, action });
                    this.commit(action, res.previousState, res.state, res.delta);
                    return true;
                });
                if (!acted) return;
            }
            throw new Error(`Bot drain exceeded ${this.maxBotActions} actions — runaway policy?`);
        } finally {
            this.draining = false;
        }
    }

    private emitTo(seatId: string, event: SeatEvent<TCounters, TFields, TCardDef, TEntityDef>): void {
        const wired = this.wire(event);
        for (const cb of this.listeners.get(seatId) ?? []) cb(wired);
    }

    /** Enforce the wire: only JSON-representable data reaches a seat. */
    private wire<T>(value: T): T {
        return JSON.parse(JSON.stringify(value)) as T;
    }
}
