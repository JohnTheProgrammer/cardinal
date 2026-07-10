// ─── Wire protocol ───────────────────────────────────────────────────────────
// The JSON envelope spoken between the client and this server. Two layers ride
// the same socket:
//   1. LOBBY — discovery/matchmaking before a game exists (browse, create,
//      join, ready). Server-mediated so it works identically on a LAN today and
//      over the internet later; there is no peer discovery.
//   2. MATCH — once two players are ready the server stands up a
//      `LocalMatchSession` (the engine's in-process host) and streams each
//      connection ONLY its own seat's events. `seatEvent` payloads are exactly
//      the engine's `SeatEvent` shape (redacted view, scrubbed delta) — full
//      truth never crosses this boundary, same as in-process play.
//
// This file is the single source of truth for both packages: the client imports
// it through its `@protocol` alias. Keep it dependency-light — only engine TYPE
// imports, so it carries no runtime weight into the browser bundle.

import type { GameAction } from '../../engine/src/engine/types.js';

export type { GameAction };

// The interaction-shape vocabulary: the seat contract's answer grammar. DSL
// choice templates declare their shape from this closed set; clients render one
// widget per kind. Pure types + one const — no runtime weight. See
// `interaction-shapes.ts` for the full rationale.
export * from './interaction-shapes.js';

/** A deck as a client submits it to a lobby (mirrors the client's DeckChoice). */
export interface DeckPayload {
  name: string;
  cards: string[];
  /** Hearthstone hero power id (unused by MTG). */
  heroPower?: string;
  /** Grand Archive material deck (unused by MTG). */
  material?: string[];
}

/** One occupied slot in a lobby, as broadcast to browsers and members. */
export interface LobbySlot {
  /** Stable per-connection player id the server assigned (e.g. 'conn_ab12'). */
  connId: string;
  name: string;
  ready: boolean;
  hasDeck: boolean;
  /** Deck PREVIEW only — name + size. Never the decklist itself (that would
   *  leak the opponent's cards); name + count is the table-stakes info a lobby
   *  shows so seatmates can see what's coming without seeing what's in it. */
  deckName?: string;
  deckSize?: number;
  /** True while this seat's connection is dropped but inside its resume grace
   *  window (the match is held open, not ended). */
  disconnected?: boolean;
}

/** Public snapshot of a lobby (what the browse list and members see). */
export interface LobbyInfo {
  id: string;
  name: string;
  gameId: string;
  /** Total seats the game needs (2 for the current games). */
  capacity: number;
  slots: LobbySlot[];
  status: 'open' | 'starting' | 'in-progress';
  /** Private lobbies are excluded from the public browse list but joinable by
   *  their id used as a share CODE (see `joinLobby`). */
  private?: boolean;
  /** Consent takeback ("undo") enabled for this table — either seat may request
   *  to rewind its last action, applied only if the opponent accepts. Chosen at
   *  lobby creation (default ON for casual). Surfaced so members see it. */
  allowTakebacks?: boolean;
}

/** The engine SeatEvent as it rides the wire (view/delta loosely typed — each
 *  game's remote match casts the view to its own PlayerViewOf).
 *  `fatal` is NEVER sent by the server — it is synthesized CLIENT-SIDE (by
 *  ServerConnection) when the transport dies under a live match (socket dropped,
 *  or the opponent left and the lobby closed). It rides the same seat feed so a
 *  game's remote match can react (end the match) through one channel. */
export type SeatEventWire =
  | { kind: 'update'; cause: GameAction; delta: GameAction[]; view: unknown; actions: GameAction[] }
  | { kind: 'error'; action: GameAction; message: string }
  | { kind: 'fatal'; message: string };

// ─── Client → Server ─────────────────────────────────────────────────────────

export type ClientMsg =
  /** First message on connect: announce a display name. */
  | { t: 'hello'; name: string }
  /** Ask for the current open-lobby list (also pushed on every change). */
  | { t: 'listLobbies' }
  /** Create a lobby and take its first seat. `private` hides it from the browse
   *  list (join-by-code only). */
  | { t: 'createLobby'; name: string; gameId: string; deck: DeckPayload; seed?: string; private?: boolean; allowTakebacks?: boolean }
  /** Take a seat in an existing lobby. `lobbyId` doubles as the share CODE — a
   *  private lobby (absent from the browse list) is joined by pasting its id. */
  | { t: 'joinLobby'; lobbyId: string; deck: DeckPayload }
  /** Reconnect to a live match after a socket drop or page refresh. The seat
   *  presents the `matchId` + per-seat `seatToken` it was handed at matchStart;
   *  `haveEvents` is how many seatEvents it has already processed so the server
   *  can replay only the tail it missed. */
  | { t: 'resume'; matchId: string; seatToken: string; haveEvents: number }
  /** Replace the deck already submitted to the current lobby. */
  | { t: 'setDeck'; deck: DeckPayload }
  /** Leave the current lobby (or match). */
  | { t: 'leaveLobby' }
  /** Toggle this seat's ready flag; when all seats are ready the match starts. */
  | { t: 'setReady'; ready: boolean }
  /** In-match: submit an intent to this connection's seat. */
  | { t: 'submit'; action: GameAction }
  /** In-match: dry-run legality request (optional; server always re-validates
   *  submits regardless, so a client may skip probing and just submit). */
  | { t: 'probe'; reqId: number; action: GameAction }
  /** In-match: ask the opponent to consent to rewinding THIS seat's last action.
   *  Only meaningful when the lobby enabled takebacks; the server routes it to
   *  the opponent as a `takebackOffer`. */
  | { t: 'requestTakeback' }
  /** In-match: the opponent's answer to a pending `takebackOffer`. On `accept`
   *  the server rewinds the host and the resync streams to both seats. */
  | { t: 'respondTakeback'; accept: boolean };

// ─── Server → Client ─────────────────────────────────────────────────────────

export type ServerMsg =
  /** Connection ack: the id this server will stamp on your seat. */
  | { t: 'welcome'; connId: string }
  /** The current open-lobby list (reply to listLobbies, and on any change). */
  | { t: 'lobbies'; lobbies: LobbyInfo[] }
  /** You are now in this lobby (reply to create/join). `seat` is your slot's
   *  connId; it becomes your engine playerId when the match starts. */
  | { t: 'lobbyJoined'; lobby: LobbyInfo; seat: string }
  /** A lobby you're in changed (someone joined/left/readied). */
  | { t: 'lobbyUpdate'; lobby: LobbyInfo }
  /** Your lobby/match ended (host left, opponent disconnected, etc.). */
  | { t: 'lobbyClosed'; reason: string }
  /** A recoverable problem with your last request. */
  | { t: 'error'; message: string }
  /** The match is live. `seat` is your engine playerId; `view`/`actions` are
   *  your seat's starting projection. `playerIds` lists all seats in order.
   *  `matchId` + `seatToken` are the credentials to `resume` after a drop. */
  | { t: 'matchStart'; gameId: string; matchId: string; seatToken: string; seat: string; playerIds: string[]; seed: string; view: unknown; actions: GameAction[]; allowTakebacks?: boolean }
  /** Reconnect accepted. `view`/`actions` are the seat's CURRENT authoritative
   *  projection (adopt as-is — the board never lies). `missed` is the tail of
   *  the seat's event log after the client's `haveEvents` cursor, for animation
   *  continuity on an in-place drop; `null` when the client fell too far behind
   *  the bounded log (or refreshed from scratch) — boot from `view` instead. */
  | { t: 'resumed'; gameId: string; matchId: string; seat: string; playerIds: string[]; seed: string; view: unknown; actions: GameAction[]; missed: SeatEventWire[] | null; allowTakebacks?: boolean }
  /** Reconnect rejected (match ended, unknown token, grace window expired). */
  | { t: 'resumeFailed'; reason: string }
  /** A settled step (or a rejection) for YOUR seat only. */
  | { t: 'seatEvent'; event: SeatEventWire }
  /** Answer to a probe (matches by reqId). */
  | { t: 'probeResult'; reqId: number; result: string | null }
  /** The opponent asked for a takeback — show the consent prompt. `from` is the
   *  requesting seat's display name. */
  | { t: 'takebackOffer'; from: string }
  /** Your takeback request was answered. `accepted` false = the opponent
   *  refused (or it could not be applied). When accepted, the rewind itself
   *  arrives as a normal `seatEvent` update (cause type `TAKEBACK`). */
  | { t: 'takebackResolved'; accepted: boolean };
