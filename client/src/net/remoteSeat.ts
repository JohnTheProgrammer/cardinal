// ─── RemoteSeat: a SeatHandle whose truth lives across the wire ──────────────
// The client-side mirror of the engine's SeatHandle. Where LocalMatchSession's
// seat reads a live in-process state, this one has only what the server streams:
// an initial redacted projection and a feed of SeatEvents. Submit crosses the
// socket; the server re-validates and streams the result back to every seat.
// A game's remote match wraps one of these and can't tell it from a local seat.

import type { GameAction, SeatEventWire } from '@cardinal/protocol';

/** What a RemoteSeat needs to reach the server (satisfied by ServerConnection). */
export interface SeatSender {
  submit(action: GameAction): void;
  /** Ask the opponent to consent to a takeback of this seat's last action. */
  requestTakeback?(): void;
  /** Answer a pending takeback offer from the opponent. */
  respondTakeback?(accept: boolean): void;
}

/** Consent-takeback signals the transport raises on the seat (distinct from game
 *  SeatEvents): the opponent asked (`offer`, show the ACCEPT/REFUSE prompt) or
 *  our own request was answered (`resolved`). */
export type TakebackSignal =
  | { kind: 'offer'; from: string }
  | { kind: 'resolved'; accepted: boolean };

/** Connection-lifecycle signals the transport raises on the seat, distinct from
 *  game SeatEvents. The game's remote match maps these to its reconnect UI:
 *  `reconnecting` (non-fatal — the socket dropped, retrying), `resync` (adopt a
 *  fresh authoritative snapshot when the missed log couldn't be replayed), and
 *  `resumed` (back live — clear the reconnecting state). */
export type SeatStatus =
  | { kind: 'reconnecting'; message: string }
  | { kind: 'resync'; view: unknown; actions: GameAction[] }
  | { kind: 'resumed' };

export class RemoteSeat {
  private handlers = new Set<(e: SeatEventWire) => void>();
  /** Events that arrived between matchStart and the match subscribing. */
  private pending: SeatEventWire[] = [];
  private live = false;
  /** The match's connection-status sink (reconnecting / resync / resumed). */
  onStatus?: (s: SeatStatus) => void;
  /** The match's consent-takeback sink (opponent offer / our request resolved). */
  onTakeback?: (s: TakebackSignal) => void;

  constructor(
    readonly playerId: string,
    /** The seat's projection at match start (the redacted starting view). */
    readonly initialView: unknown,
    readonly initialActions: GameAction[],
    private readonly sender: SeatSender,
  ) {}

  /** Subscribe to this seat's stream; returns an unsubscribe. Buffered events
   *  (opponent moves that landed before the match wired up) flush on first
   *  subscribe, so no step is lost between matchStart and the controller boot. */
  onEvent(cb: (e: SeatEventWire) => void): () => void {
    this.handlers.add(cb);
    if (!this.live) {
      this.live = true;
      const buffered = this.pending;
      this.pending = [];
      for (const e of buffered) cb(e);
    }
    return () => this.handlers.delete(cb);
  }

  /** The connection calls this for every seatEvent addressed to this seat. */
  feed(event: SeatEventWire): void {
    if (!this.live) {
      this.pending.push(event);
      return;
    }
    for (const h of this.handlers) h(event);
  }

  /** The connection raises a transport-lifecycle signal (reconnecting/resumed). */
  feedStatus(status: SeatStatus): void {
    this.onStatus?.(status);
  }

  /** The connection raises a consent-takeback signal (offer / resolved). */
  feedTakeback(signal: TakebackSignal): void {
    this.onTakeback?.(signal);
  }

  submit(action: GameAction): void {
    this.sender.submit(action);
  }

  /** Ask the opponent to consent to rewinding this seat's last action. */
  requestTakeback(): void {
    this.sender.requestTakeback?.();
  }

  /** Answer a pending takeback offer from the opponent. */
  respondTakeback(accept: boolean): void {
    this.sender.respondTakeback?.(accept);
  }

  /**
   * Optimistic legality oracle. A remote seat has no truth to dry-run, so it
   * accepts locally (null) and lets the server be the authority: an illegal
   * submit comes back as a seat error the controller surfaces as a toast. This
   * is the transport approximation the engine's SeatHandle doc explicitly
   * permits — it can never corrupt a match (the host re-validates every submit),
   * it only means probe-driven UI filters over-offer until a submit is tried.
   */
  probe(_action: GameAction): string | null {
    return null;
  }
}
