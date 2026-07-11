// ─── MatchHost: bridge a LocalMatchSession's seats onto connections ──────────
// One per running match. Owns the engine host (full truth) and hands each
// connection ONLY its own seat's event stream — the same redaction boundary the
// engine enforces in-process, now with a socket in the middle. Submit/probe
// route to the named seat; the engine re-validates every submit, so a client
// can be trusted with neither truth nor rule enforcement.
//
// RESUMABILITY: each seat keeps a bounded event log (every SeatEventWire it was
// sent). On a socket drop the lobby holds the match open for a grace window and,
// when the seat reconnects, `rebind` swaps in the new connection's sink and
// replays the tail the client missed. The engine subscription is stable across
// reconnects (we swap the sink, never re-subscribe), so no step is ever lost in
// the gap — it lands in the log and is replayed.

import type { AnySession } from './games.js';
import type { GameAction, SeatEventWire } from '../../protocol/src/index.js';

type Seat = ReturnType<AnySession['seat']>;

/** Bounded per-seat log cap. A real socket drop reconnects within seconds, so
 *  the missed tail is tiny; this only bounds a pathological long gap. When a
 *  client's cursor falls before the retained window, rebind returns null and the
 *  client re-baselines from the current snapshot (always correct — the view is
 *  authoritative) instead of replaying. Each entry is a full redacted view, so
 *  the cap also bounds memory. */
const LOG_CAP = 512;

interface SeatRec {
  seat: Seat;
  /** Live sink (the current connection's send). Swapped by attach/rebind. */
  sink?: (e: SeatEventWire) => void;
  /** Ring of recent events; `base` is the absolute index of log[0]. */
  log: SeatEventWire[];
  base: number;
}

export class MatchHost {
  private seats = new Map<string, SeatRec>();
  private unsubs: (() => void)[] = [];

  constructor(private session: AnySession, readonly playerIds: string[]) {
    for (const pid of playerIds) {
      const rec: SeatRec = { seat: session.seat(pid), log: [], base: 0 };
      this.seats.set(pid, rec);
      // Subscribe ONCE, for the life of the match. The wrapper always records to
      // the log (so a step that lands while the seat is disconnected is kept for
      // replay) then forwards to whatever sink is currently bound.
      this.unsubs.push(rec.seat.onEvent((e: SeatEventWire) => {
        rec.log.push(e);
        if (rec.log.length > LOG_CAP) { rec.log.shift(); rec.base++; }
        rec.sink?.(e);
      }));
    }
  }

  /** Bind a connection's sink to its seat and return the seat's current
   *  projection for the matchStart snapshot. Subscribe ALL seats before any
   *  client is told the match started (see server startMatch). */
  attach(playerId: string, sink: (e: SeatEventWire) => void): { view: unknown; actions: GameAction[] } {
    const rec = this.rec(playerId);
    rec.sink = sink;
    return { view: rec.seat.view(), actions: rec.seat.actions() };
  }

  /** Re-bind a reconnecting seat to its new connection's sink and return the
   *  events it missed (log entries at/after `haveEvents`). Returns null when the
   *  cursor is older than the retained log — the caller re-baselines the client
   *  from `snapshot` instead. */
  rebind(playerId: string, sink: (e: SeatEventWire) => void, haveEvents: number): SeatEventWire[] | null {
    const rec = this.rec(playerId);
    rec.sink = sink;
    if (haveEvents < rec.base) return null; // fell behind the ring → use snapshot
    return rec.log.slice(haveEvents - rec.base);
  }

  /** A disconnected seat: detach its (dead) sink so a stray late event isn't
   *  pushed at a closed socket. The log keeps recording for the eventual replay. */
  detach(playerId: string): void {
    const rec = this.seats.get(playerId);
    if (rec) rec.sink = undefined;
  }

  /** The seat's current authoritative projection (resume re-baseline). */
  snapshot(playerId: string): { view: unknown; actions: GameAction[] } {
    const rec = this.rec(playerId);
    return { view: rec.seat.view(), actions: rec.seat.actions() };
  }

  submit(playerId: string, action: GameAction): void {
    // stamp the seat's own id so a client can never act as another seat
    this.seats.get(playerId)?.seat.submit({ ...action, playerId });
  }

  probe(playerId: string, action: GameAction): string | null {
    const rec = this.seats.get(playerId);
    if (!rec) return `No seat '${playerId}'.`;
    return rec.seat.probe({ ...action, playerId });
  }

  /** Consent takeback: whether `playerId` has an action a takeback could rewind
   *  (the gate before offering the opponent the prompt). */
  canTakeback(playerId: string): boolean {
    return this.session.canTakeback(playerId);
  }

  /** Apply a consented takeback for `playerId`. The rewound state re-streams to
   *  every seat through the normal seat feed (the host's `commit`), so the
   *  redaction boundary is unchanged — no seat receives truth. Returns the
   *  rewound root action (for the resolved notice / toast), or null if there was
   *  nothing to take back. */
  takeback(playerId: string): GameAction | null {
    return this.session.takeback(playerId);
  }

  /** Local legal undo (Arena-style): instantly rewind `playerId`'s last root
   *  action iff the session proves it information-neutral and consequence-free
   *  (see LocalMatchSession.localUndo). No consent, no lobby toggle. Returns
   *  the undone action, or null when it doesn't qualify (the caller then falls
   *  back to the consent-takeback protocol). */
  localUndo(playerId: string): GameAction | null {
    return this.session.localUndo(playerId);
  }

  private rec(playerId: string): SeatRec {
    const rec = this.seats.get(playerId);
    if (!rec) throw new Error(`MatchHost has no seat '${playerId}'`);
    return rec;
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.seats.clear();
  }
}
