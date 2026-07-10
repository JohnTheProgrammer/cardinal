// ─── ServerConnection: the client's socket to the match server ───────────────
// Owns the browser WebSocket and speaks the wire protocol. Two responsibilities:
// the LOBBY API (browse/create/join/ready — surfaced to the setup shell via
// callbacks) and, once a match starts, minting the RemoteSeat the game
// controller plays through. Everything is callback-driven; there is no polling.
//
// RESILIENCE: a socket drop under a LIVE match is NOT fatal. The server holds
// the match open for a grace window; this connection auto-reconnects with capped
// backoff and RESUMES the seat (replaying the tail it missed). Only when the
// grace window truly expires does the match end. The resume credentials
// (matchId + seatToken) are mirrored into sessionStorage, so an accidental page
// refresh can reconnect to the same match too (see main.ts).

import type { ClientMsg, ServerMsg, LobbyInfo, DeckPayload, GameAction, SeatEventWire } from '@cardinal/protocol';
import { RemoteSeat } from './remoteSeat';

export interface MatchStartInfo {
  gameId: string;
  seat: string;
  seed: string;
  playerIds: string[];
  remote: RemoteSeat;
  /** Consent takeback enabled for this table (drives the REQUEST TAKEBACK UI). */
  allowTakebacks: boolean;
}

export interface ConnectionHandlers {
  onOpen?: () => void;
  /** Socket closed for good (server gone / we disconnected) with no live match
   *  to resume — the setup shell reacts (offer Reconnect). */
  onClose?: () => void;
  /** A recoverable server-side error (bad request, deck rejected, …). */
  onError?: (message: string) => void;
  onLobbies?: (lobbies: LobbyInfo[]) => void;
  onLobbyJoined?: (lobby: LobbyInfo, seat: string) => void;
  onLobbyUpdate?: (lobby: LobbyInfo) => void;
  onLobbyClosed?: (reason: string) => void;
  onMatchStart?: (info: MatchStartInfo) => void;
  /** Resume was rejected (match ended / grace expired / bad token). */
  onResumeFailed?: (reason: string) => void;
}

/** Persisted resume ticket (sessionStorage) so a page refresh can rejoin. */
export interface ResumeTicket { url: string; name: string; matchId: string; seatToken: string }
const RESUME_KEY = 'cgc-resume';
const hasSession = (): boolean => typeof sessionStorage !== 'undefined';
export function loadResumeTicket(): ResumeTicket | undefined {
  if (!hasSession()) return undefined;
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    const t = raw ? (JSON.parse(raw) as ResumeTicket) : undefined;
    return t && t.matchId && t.seatToken && t.url ? t : undefined;
  } catch { return undefined; }
}
function saveResumeTicket(t: ResumeTicket): void { if (hasSession()) sessionStorage.setItem(RESUME_KEY, JSON.stringify(t)); }
export function clearResumeTicket(): void { if (hasSession()) sessionStorage.removeItem(RESUME_KEY); }

/** THE single code path for an INTENTIONAL user exit back to the setup shell —
 *  the LEAVE GAME button, the game-over MAIN MENU button, any "return to menu".
 *  It INVALIDATES the resume ticket BEFORE navigating, so the boot-time
 *  auto-resume in main.ts can never fire for a leave the user chose. Accidental
 *  refresh/crash does NOT pass through here, so it remains the only path that
 *  resumes — which is exactly the intended asymmetry (user decision 2026-07-10:
 *  "leave must beat auto-reconnect"). Navigation defaults to reloading the bare
 *  path (the shell boots whenever no ?game= param is present). */
export function leaveToMainMenu(navigate: () => void = () => { if (typeof window !== 'undefined') window.location.href = window.location.pathname; }): void {
  clearResumeTicket();
  navigate();
}

/** How long the client keeps trying to reconnect a dropped match (mirrors the
 *  server's grace window). Backoff is capped so it retries steadily near the end. */
const RECONNECT_WINDOW_MS = 5 * 60_000;
const RECONNECT_CAP_MS = 30_000;

/** Default server address: MIRRORS THE PAGE SCHEME (https→wss, http→ws) so an
 *  https-served client isn't blocked from connecting. Same host as the page.
 *  Port heuristic: a page on 80/443 (a tunnel or the server's single-process
 *  hosting) reuses the origin (no port); a Vite dev/preview page (4611/5173)
 *  points at the standalone ws server on :4620; any other port is assumed to be
 *  single-process hosting and is reused. Always overridable in the UI. */
export function defaultServerUrl(): string {
  const loc = typeof location !== 'undefined' ? location : undefined;
  const host = loc?.hostname || 'localhost';
  const scheme = loc?.protocol === 'https:' ? 'wss' : 'ws';
  const port = loc?.port ?? '';
  if (port === '') return `${scheme}://${host}`;
  if (port === '4611' || port === '5173') return `${scheme}://${host}:4620`;
  return `${scheme}://${host}:${port}`;
}

export class ServerConnection {
  readonly handlers: ConnectionHandlers = {};
  connId = '';
  private ws?: WebSocket;
  private seat?: RemoteSeat;
  /** One-shot latch: once a live match has been told it's dead, don't spam it. */
  private matchFailed = false;
  /** Resume credentials for the live match; drives reconnect + refresh-resume. */
  private resume?: { matchId: string; seatToken: string };
  /** How many seatEvents we've processed — the server replays only past this. */
  private seatEventsReceived = 0;
  private closedByUs = false;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private reconnectDeadline = 0;
  private reconnectAttempt = 0;

  constructor(readonly url: string, readonly name: string) {}

  private failMatch(message: string): void {
    if (!this.seat || this.matchFailed) return;
    this.matchFailed = true;
    this.seat.feed({ kind: 'fatal', message });
  }

  connect(): void {
    this.closedByUs = false;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.send({ t: 'hello', name: this.name });
      // If we hold resume credentials (a live match dropped, or a page refresh),
      // ask the server to resume the seat and replay what we missed.
      if (this.resume) {
        this.send({ t: 'resume', matchId: this.resume.matchId, seatToken: this.resume.seatToken, haveEvents: this.seatEventsReceived });
      }
      this.handlers.onOpen?.();
    };
    ws.onclose = () => {
      if (this.closedByUs) { this.handlers.onClose?.(); return; }
      // A drop while a match is resumable: reconnect within the grace window
      // instead of ending the match. Tell the table (non-fatal) we're retrying.
      if (this.resume) {
        this.seat?.feedStatus({ kind: 'reconnecting', message: 'Connection lost — reconnecting…' });
        this.scheduleReconnect();
        return;
      }
      // No live match to resume — the shell handles it (offers Reconnect).
      this.handlers.onClose?.();
    };
    ws.onerror = () => this.handlers.onError?.('Could not reach the server.');
    ws.onmessage = ev => {
      let msg: ServerMsg;
      try { msg = JSON.parse(ev.data as string) as ServerMsg; } catch { return; }
      this.route(msg);
    };
  }

  /** Begin a fresh resume (page refresh): set the ticket and connect. */
  resumeFrom(matchId: string, seatToken: string): void {
    this.resume = { matchId, seatToken };
    this.seatEventsReceived = 0;
    this.connect();
  }

  private scheduleReconnect(): void {
    if (this.reconnectDeadline === 0) this.reconnectDeadline = Date.now() + RECONNECT_WINDOW_MS;
    if (Date.now() >= this.reconnectDeadline) {
      this.giveUpResume('Could not reconnect — the match has ended.');
      return;
    }
    const delay = Math.min(RECONNECT_CAP_MS, 1000 * 2 ** this.reconnectAttempt);
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = undefined; }
    this.reconnectDeadline = 0;
    this.reconnectAttempt = 0;
  }

  /** Reconnect/resume failed for good — end the match and drop the ticket. */
  private giveUpResume(message: string): void {
    this.clearReconnect();
    this.resume = undefined;
    clearResumeTicket();
    this.failMatch(message);
    this.handlers.onResumeFailed?.(message);
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  disconnect(): void {
    // Explicit teardown (user left / abandoned) — stop retrying and drop resume.
    this.closedByUs = true;
    this.clearReconnect();
    this.resume = undefined;
    clearResumeTicket();
    this.ws?.close();
  }

  // ── lobby API ──────────────────────────────────────────────────────────────
  listLobbies(): void { this.send({ t: 'listLobbies' }); }
  createLobby(name: string, gameId: string, deck: DeckPayload, seed?: string, isPrivate?: boolean, allowTakebacks?: boolean): void {
    this.send({
      t: 'createLobby', name, gameId, deck,
      ...(seed ? { seed } : {}),
      ...(isPrivate ? { private: true } : {}),
      // send the flag whenever the caller specified it (server default is ON)
      ...(allowTakebacks === undefined ? {} : { allowTakebacks }),
    });
  }
  joinLobby(lobbyId: string, deck: DeckPayload): void { this.send({ t: 'joinLobby', lobbyId, deck }); }
  setDeck(deck: DeckPayload): void { this.send({ t: 'setDeck', deck }); }
  setReady(ready: boolean): void { this.send({ t: 'setReady', ready }); }
  leaveLobby(): void { this.send({ t: 'leaveLobby' }); }

  // ── consent takeback (surfaced to the RemoteSeat via SeatSender) ────────────
  /** Ask the opponent to consent to rewinding our last action. */
  requestTakeback(): void { this.send({ t: 'requestTakeback' }); }
  /** Answer the opponent's pending takeback offer. */
  respondTakeback(accept: boolean): void { this.send({ t: 'respondTakeback', accept }); }

  /** Used by the RemoteSeat to push an intent (the seat stamps its own id). */
  submit(action: GameAction): void {
    if (!this.connected) {
      // Don't drop the click into the void — feed an error every time (not the
      // one-shot failMatch): a reconnecting player who clicks Pass must be told
      // it didn't send. The reconnect loop is separately carrying the recovery.
      this.seat?.feed({
        kind: 'error', action,
        message: 'Not connected — your action was not sent. Reconnecting…',
      });
      return;
    }
    this.send({ t: 'submit', action });
  }

  private send(msg: ClientMsg): void {
    if (this.connected) this.ws!.send(JSON.stringify(msg));
  }

  private deliverSeatEvent(e: SeatEventWire): void {
    this.seatEventsReceived++;
    this.seat?.feed(e);
  }

  private route(msg: ServerMsg): void {
    switch (msg.t) {
      case 'welcome': this.connId = msg.connId; break;
      case 'lobbies': this.handlers.onLobbies?.(msg.lobbies); break;
      case 'lobbyJoined': this.handlers.onLobbyJoined?.(msg.lobby, msg.seat); break;
      case 'lobbyUpdate': this.handlers.onLobbyUpdate?.(msg.lobby); break;
      case 'lobbyClosed':
        // A live match ended for good (opponent left / grace expired). Drop the
        // resume ticket and tell the table, not the (destroyed) lobby UI.
        this.clearReconnect();
        this.resume = undefined;
        clearResumeTicket();
        if (this.seat) this.failMatch(`Match ended: ${msg.reason}`);
        this.seat = undefined;
        this.handlers.onLobbyClosed?.(msg.reason);
        break;
      case 'error':
        if (this.seat) this.seat.feed({ kind: 'error', action: { type: '', playerId: '' } as GameAction, message: msg.message });
        else this.handlers.onError?.(msg.message);
        break;
      case 'matchStart': {
        this.seatEventsReceived = 0;
        this.resume = { matchId: msg.matchId, seatToken: msg.seatToken };
        saveResumeTicket({ url: this.url, name: this.name, matchId: msg.matchId, seatToken: msg.seatToken });
        const remote = new RemoteSeat(msg.seat, msg.view, msg.actions, this);
        this.seat = remote;
        this.handlers.onMatchStart?.({
          gameId: msg.gameId, seat: msg.seat, seed: msg.seed, playerIds: msg.playerIds, remote,
          allowTakebacks: msg.allowTakebacks === true,
        });
        break;
      }
      case 'resumed': {
        this.clearReconnect();
        this.resume = { matchId: msg.matchId, seatToken: this.resume?.seatToken ?? '' };
        if (this.seat) {
          // In-place drop: keep the SAME seat/controller. Replay the missed tail
          // (it animates through the normal pump) or re-baseline to the current
          // snapshot when we fell behind the server's bounded log.
          if (msg.missed) for (const e of msg.missed) this.deliverSeatEvent(e);
          else this.seat.feedStatus({ kind: 'resync', view: msg.view, actions: msg.actions });
          this.seat.feedStatus({ kind: 'resumed' });
        } else {
          // Page refresh: no controller yet — build the seat from the snapshot
          // and boot the match through the normal start path.
          this.seatEventsReceived = 0;
          this.matchFailed = false;
          const remote = new RemoteSeat(msg.seat, msg.view, msg.actions, this);
          this.seat = remote;
          this.handlers.onMatchStart?.({
            gameId: msg.gameId, seat: msg.seat, seed: msg.seed, playerIds: msg.playerIds, remote,
            allowTakebacks: msg.allowTakebacks === true,
          });
        }
        break;
      }
      case 'resumeFailed':
        this.giveUpResume(msg.reason);
        break;
      case 'seatEvent': this.deliverSeatEvent(msg.event); break;
      case 'probeResult': /* optimistic probe: not awaited today */ break;
      case 'takebackOffer': this.seat?.feedTakeback({ kind: 'offer', from: msg.from }); break;
      case 'takebackResolved': this.seat?.feedTakeback({ kind: 'resolved', accepted: msg.accepted }); break;
    }
  }
}
