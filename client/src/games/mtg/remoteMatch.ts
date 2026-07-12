// ─── MtgRemoteMatch: the MtgMatch backed by a networked seat ─────────────────
// The socket twin of MtgHotseat. Where the hotseat owns a LocalMatchSession and
// can flip between two seats, a remote client holds exactly ONE seat and never
// sees truth: its perspective is fixed to this player, `state`/`actions` are its
// own redacted projection, and the opponent's moves arrive as queued steps the
// controller pumps (identical to bot mode — a bot turn and a remote turn are the
// same burst of steps to the client). Submit/probe cross the wire; debug hooks
// that need full truth are inert.

import type { RemoteSeat } from '../../net/remoteSeat';
import { mtgDsl } from './engine';
import type { GameAction, MtgMatch, MtgStep, MState } from './engine';

/** The action guard shape, structurally — read-only `(state, action, ctx) => true | string`.
 *  We call it with our redacted view in `state`; for our own plays the view holds
 *  everything the guard reads (our hand is un-stubbed in our own projection). */
type Guard = (state: unknown, action: GameAction, ctx: { origin: 'external' }) => true | string;

export class MtgRemoteMatch implements MtgMatch {
  readonly perspective: string;
  state: MState;
  actions: GameAction[];
  /** Steps arrive asynchronously and get pumped one at a time — like bot mode. */
  readonly botMode = true;

  onChanged?: () => void;
  onError?: (message: string) => void;
  onStep?: (step: MtgStep) => void;
  onUpdates?: () => void;
  /** Transport died under the match (grace window expired). Fatal: the
   *  controller ends the match — there is nothing left to recover to. */
  onTerminated?: (message: string) => void;
  /** Socket dropped but recoverable — the connection is reconnecting. */
  onReconnecting?: (message: string) => void;
  /** Reconnected and resumed — clear the reconnecting state. */
  onResumed?: () => void;
  /** The opponent asked for a takeback — show the consent prompt. */
  onTakebackOffer?: (from: string) => void;
  /** Our own takeback request was answered (accepted → rewind incoming). */
  onTakebackResolved?: (accepted: boolean) => void;

  private queue: MtgStep[] = [];

  /** Latest host verdict: is a consent-free local undo available (batch 9 K)? */
  undoableNow = false;

  constructor(private readonly remote: RemoteSeat, readonly allowTakebacks = false) {
    this.perspective = remote.playerId;
    this.state = remote.initialView as MState;
    this.actions = remote.initialActions;
    remote.onEvent(e => {
      if (e.kind === 'update') {
        const step = e as unknown as MtgStep; // SeatEventWire.update ≡ SeatUpdate
        // batch 9 K: the host's canLocalUndo verdict rides every update
        this.undoableNow = (e as { undoable?: boolean }).undoable === true;
        this.onStep?.(step); // telemetry at receipt, before pacing
        this.queue.push(step);
        this.onUpdates?.();
      } else if (e.kind === 'fatal') {
        this.onTerminated?.(e.message); // connection gone for good — end the match
      } else {
        // the server rejected one of OUR submits (probe is optimistic remotely)
        this.onError?.(e.message);
      }
    });
    // Transport lifecycle (separate from game events): reconnecting is NON-fatal,
    // resync adopts a fresh authoritative snapshot, resumed clears the banner.
    remote.onStatus = s => {
      if (s.kind === 'reconnecting') {
        this.onReconnecting?.(s.message);
      } else if (s.kind === 'resync') {
        // The board never lies: drop any stale queued steps and adopt the
        // server's current projection wholesale, then re-render.
        this.queue = [];
        this.state = s.view as MState;
        this.actions = s.actions;
        this.onResumed?.();
        this.onChanged?.();
      } else {
        this.onResumed?.();
      }
    };
    // Consent takeback: the opponent's offer (show the prompt) or the verdict on
    // our own request. The rewind itself, once accepted, arrives as an ordinary
    // 'update' step (cause type TAKEBACK) through the queue above.
    remote.onTakeback = s => {
      if (s.kind === 'offer') this.onTakebackOffer?.(s.from);
      else this.onTakebackResolved?.(s.accepted);
    };
  }

  get hasQueued(): boolean {
    return this.queue.length > 0;
  }

  /** Make the next queued step's projection current (perspective is fixed). */
  consume(): MtgStep | null {
    const step = this.queue.shift() ?? null;
    if (step) {
      this.state = step.view;
      this.actions = step.actions;
    }
    return step;
  }

  /**
   * Client-side legality — no server round-trip. The engine guarantees a root
   * action's `dispatch` errors IFF its own `guard` (external origin) rejects, so
   * running that guard against our current view is the exact answer the local
   * host would give — for our OWN actions, whose inputs (our hand, the public
   * board) are all present in our projection. The server still re-validates every
   * submit as the anti-cheat authority, so a divergence on a hidden-info action
   * can never corrupt a match; and a guard that reaches for state redacted out of
   * our view throws → we defer to the server (accept) rather than falsely reject.
   */
  probe(action: GameAction): string | null {
    const playerId = action.playerId ?? this.perspective;
    if (playerId !== this.perspective) return 'Not your seat to act.';
    const guard = mtgDsl.gameActions[action.type]?.guard as Guard | undefined;
    if (!guard) return null; // no guard ⇒ engine accepts any well-formed instance
    try {
      const verdict = guard(this.state, { ...action, playerId }, { origin: 'external' });
      return verdict === true ? null : verdict;
    } catch {
      return null; // guard needed truth we don't hold — let the server decide
    }
  }

  submit(action: GameAction): void {
    if (action.playerId && action.playerId !== this.perspective) return; // never act for the opponent
    this.remote.submit(action);
  }

  /** Ask the opponent to consent to rewinding our last action. */
  requestTakeback(): void {
    this.remote.requestTakeback();
  }

  /** Answer the opponent's pending takeback offer. */
  respondTakeback(accept: boolean): void {
    this.remote.respondTakeback(accept);
  }

  get gameOver(): boolean {
    return !!this.state.counters.game_over;
  }

  get winner(): string {
    return this.state.counters.winner;
  }

  // ─── debug hooks — no client-side truth over the wire, so these are inert ──
  readonly undoDepth = 0;
  undo(): boolean {
    return false;
  }
  /** Only the redacted view exists here — returned for console inspection. */
  truth(): unknown {
    return this.state;
  }
  mutate(_edit: (draft: unknown) => void): void {
    console.warn('[cgc:mtg] direct state editing is disabled in a networked match.');
  }
}
