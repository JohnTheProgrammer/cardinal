// ─── Card-game match server ──────────────────────────────────────────────────
// A WebSocket server with two layers over one socket: a LOBBY for matchmaking
// and a MATCH bridge that streams each connection its own engine seat. See
// protocol.ts for the envelope. Runs the engine SOURCE via tsx (same source the
// browser client renders), so a match here enforces exactly the client's rules.
//
//   npm start          → binds localhost:4620
//   npm run start:lan  → binds 0.0.0.0 (reachable from other devices on the
//                        wifi; open the port in the firewall too). The wire is
//                        transport-neutral — the same server is the online host.

import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { getGameModule, listGames, type SeatSpec } from './games.js';
import { MatchHost } from './match.js';
import type {
  ClientMsg,
  ServerMsg,
  LobbyInfo,
  DeckPayload,
  GameAction,
} from '../../protocol/src/index.js';

/** A blank action carrier for server-synthesized informational seat errors
 *  (opponent-disconnected / -reconnected notices). The client's match routes a
 *  seat `error` to a toast; the action field is unused for these notices. */
const NOTICE_ACTION = { type: '', playerId: '' } as unknown as GameAction;

const PORT = Number(process.env.PORT ?? 4620);
const HOST = process.env.HOST ?? 'localhost';

// ─── connection + lobby state ────────────────────────────────────────────────

interface ClientConn {
  id: string;
  name: string;
  ws: WebSocket;
  lobbyId?: string;
}

interface Member {
  conn: ClientConn;
  deck?: DeckPayload;
  ready: boolean;
  /** Engine seat id, assigned at match start (join order → game.seatIds). */
  playerId?: string;
  /** Per-seat resume credential, minted at match start. */
  seatToken?: string;
  /** True while this seat's socket is dropped inside its grace window. */
  disconnected?: boolean;
  /** Grace-window timer: fires to close the match if the seat never returns. */
  graceTimer?: ReturnType<typeof setTimeout>;
}

interface Lobby {
  id: string;
  name: string;
  gameId: string;
  seed?: string;
  /** The actual seed the match was started with (seed ?? minted). Held so a
   *  resume reports the same value the match booted with. */
  matchSeed?: string;
  private: boolean;
  /** Consent takeback enabled for this table (lobby toggle, default ON). */
  allowTakebacks: boolean;
  members: Member[];
  status: 'open' | 'starting' | 'in-progress';
  host?: MatchHost;
  /** The seat whose takeback request is awaiting the opponent's answer, if any. */
  pendingTakeback?: string;
}

const conns = new Map<string, ClientConn>();
const lobbies = new Map<string, Lobby>();
/** seatToken → its lobby + seat, for O(1) resume lookup. */
const tokens = new Map<string, { lobbyId: string; playerId: string }>();

/** How long a live match is held open after a seat drops, awaiting reconnect. */
const GRACE_MS = Number(process.env.RESUME_GRACE_MS ?? 5 * 60_000);

let idSeq = 0;
const mkId = (prefix: string): string =>
  `${prefix}_${(idSeq++).toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

// ─── serialization helpers ───────────────────────────────────────────────────

function send(conn: ClientConn, msg: ServerMsg): void {
  if (conn.ws.readyState === WebSocket.OPEN) conn.ws.send(JSON.stringify(msg));
}

function lobbyInfo(lobby: Lobby): LobbyInfo {
  const game = getGameModule(lobby.gameId);
  return {
    id: lobby.id,
    name: lobby.name,
    gameId: lobby.gameId,
    capacity: game?.capacity ?? lobby.members.length,
    status: lobby.status,
    private: lobby.private,
    allowTakebacks: lobby.allowTakebacks,
    slots: lobby.members.map(m => ({
      connId: m.conn.id,
      name: m.conn.name,
      ready: m.ready,
      hasDeck: m.deck !== undefined,
      // PREVIEW only — name + size, never the list (don't leak the decklist).
      ...(m.deck ? { deckName: m.deck.name, deckSize: m.deck.cards.length } : {}),
      ...(m.disconnected ? { disconnected: true } : {}),
    })),
  };
}

/** Open lobbies, newest last — what the browse list shows. PRIVATE lobbies are
 *  excluded (they're join-by-code only). */
function openLobbies(): LobbyInfo[] {
  return [...lobbies.values()].filter(l => l.status === 'open' && !l.private).map(lobbyInfo);
}

/** Push the browse list to every connection that isn't currently in a match. */
function broadcastLobbies(): void {
  const list = openLobbies();
  for (const conn of conns.values()) {
    const lobby = conn.lobbyId ? lobbies.get(conn.lobbyId) : undefined;
    if (lobby && lobby.status === 'in-progress') continue;
    send(conn, { t: 'lobbies', lobbies: list });
  }
}

function pushLobbyUpdate(lobby: Lobby): void {
  const info = lobbyInfo(lobby);
  for (const m of lobby.members) send(m.conn, { t: 'lobbyUpdate', lobby: info });
}

// ─── lobby operations ────────────────────────────────────────────────────────

function currentLobby(conn: ClientConn): Lobby | undefined {
  return conn.lobbyId ? lobbies.get(conn.lobbyId) : undefined;
}

function createLobby(conn: ClientConn, msg: Extract<ClientMsg, { t: 'createLobby' }>): void {
  if (currentLobby(conn)) return void send(conn, { t: 'error', message: 'Already in a lobby.' });
  const game = getGameModule(msg.gameId);
  if (!game) return void send(conn, { t: 'error', message: `Unknown game '${msg.gameId}'.` });
  const problem = game.validateDeck(msg.deck);
  if (problem) return void send(conn, { t: 'error', message: `Deck rejected: ${problem}` });

  const lobby: Lobby = {
    id: mkId('lobby'),
    name: msg.name.trim() || `${conn.name}'s table`,
    gameId: msg.gameId,
    private: msg.private === true,
    // Default ON for casual tables; a competitive host unticks the toggle.
    allowTakebacks: msg.allowTakebacks !== false,
    ...(msg.seed ? { seed: msg.seed } : {}),
    members: [{ conn, deck: msg.deck, ready: false }],
    status: 'open',
  };
  lobbies.set(lobby.id, lobby);
  conn.lobbyId = lobby.id;
  send(conn, { t: 'lobbyJoined', lobby: lobbyInfo(lobby), seat: conn.id });
  broadcastLobbies();
}

function joinLobby(conn: ClientConn, msg: Extract<ClientMsg, { t: 'joinLobby' }>): void {
  if (currentLobby(conn)) return void send(conn, { t: 'error', message: 'Already in a lobby.' });
  const lobby = lobbies.get(msg.lobbyId);
  if (!lobby || lobby.status !== 'open') return void send(conn, { t: 'error', message: 'Lobby is not open.' });
  const game = getGameModule(lobby.gameId)!;
  if (lobby.members.length >= game.capacity) return void send(conn, { t: 'error', message: 'Lobby is full.' });
  const problem = game.validateDeck(msg.deck);
  if (problem) return void send(conn, { t: 'error', message: `Deck rejected: ${problem}` });

  lobby.members.push({ conn, deck: msg.deck, ready: false });
  conn.lobbyId = lobby.id;
  send(conn, { t: 'lobbyJoined', lobby: lobbyInfo(lobby), seat: conn.id });
  pushLobbyUpdate(lobby);
  broadcastLobbies();
}

function setDeck(conn: ClientConn, deck: DeckPayload): void {
  const lobby = currentLobby(conn);
  if (!lobby || lobby.status !== 'open') return;
  const game = getGameModule(lobby.gameId)!;
  const problem = game.validateDeck(deck);
  if (problem) return void send(conn, { t: 'error', message: `Deck rejected: ${problem}` });
  const member = lobby.members.find(m => m.conn === conn);
  if (!member) return;
  member.deck = deck;
  member.ready = false; // a deck change drops readiness
  pushLobbyUpdate(lobby);
}

function setReady(conn: ClientConn, ready: boolean): void {
  const lobby = currentLobby(conn);
  if (!lobby || lobby.status !== 'open') return;
  const member = lobby.members.find(m => m.conn === conn);
  if (!member) return;
  if (ready && !member.deck) return void send(conn, { t: 'error', message: 'Submit a deck before readying.' });
  member.ready = ready;
  pushLobbyUpdate(lobby);

  const game = getGameModule(lobby.gameId)!;
  if (lobby.members.length === game.capacity && lobby.members.every(m => m.ready && m.deck)) {
    startMatch(lobby);
  }
}

function startMatch(lobby: Lobby): void {
  const game = getGameModule(lobby.gameId)!;
  lobby.status = 'starting';
  const seed = lobby.seed ?? `net-${Date.now().toString(36)}`;
  lobby.matchSeed = seed;

  // join order → engine seat ids (host first); mint a resume token per seat
  const seats: SeatSpec[] = lobby.members.map((m, i) => {
    m.playerId = game.seatIds[i]!;
    m.seatToken = mkId('seat');
    tokens.set(m.seatToken, { lobbyId: lobby.id, playerId: m.playerId });
    return { playerId: m.playerId, deck: m.deck! };
  });

  let host: MatchHost;
  try {
    host = new MatchHost(game.buildSession(seats, seed, { allowTakebacks: lobby.allowTakebacks }), game.seatIds.slice(0, seats.length));
  } catch (err) {
    // an illegal deck slipped past validation, or the factory threw — abort the
    // lobby cleanly rather than wedging it in 'starting'
    lobby.status = 'open';
    for (const m of lobby.members) {
      m.ready = false;
      send(m.conn, { t: 'error', message: `Could not start match: ${(err as Error).message}` });
    }
    pushLobbyUpdate(lobby);
    return;
  }
  lobby.host = host;

  // Subscribe EVERY seat before telling anyone the match began — the seat
  // stream isn't replayed, so a late subscriber would miss the first steps.
  const snapshots = lobby.members.map(m => ({
    member: m,
    snap: host.attach(m.playerId!, event => send(m.conn, { t: 'seatEvent', event })),
  }));
  lobby.status = 'in-progress';
  for (const { member, snap } of snapshots) {
    send(member.conn, {
      t: 'matchStart',
      gameId: lobby.gameId,
      matchId: lobby.id,
      seatToken: member.seatToken!,
      seat: member.playerId!,
      playerIds: game.seatIds.slice(0, lobby.members.length),
      seed,
      view: snap.view,
      actions: snap.actions,
      allowTakebacks: lobby.allowTakebacks,
    });
  }
  broadcastLobbies();
}

/** Tear down a lobby: notify the survivors, dispose the match, drop it. */
function closeLobby(lobby: Lobby, reason: string, except?: ClientConn): void {
  lobby.host?.dispose();
  for (const m of lobby.members) {
    if (m.graceTimer) { clearTimeout(m.graceTimer); m.graceTimer = undefined; }
    if (m.seatToken) tokens.delete(m.seatToken);
    m.conn.lobbyId = undefined;
    // Don't send to `except` (the leaver), nor to a disconnected seat (its
    // socket is gone / awaiting resume — nothing to notify).
    if (m.conn !== except && !m.disconnected) send(m.conn, { t: 'lobbyClosed', reason });
  }
  lobbies.delete(lobby.id);
  broadcastLobbies();
}

function leaveLobby(conn: ClientConn): void {
  const lobby = currentLobby(conn);
  if (!lobby) return;
  conn.lobbyId = undefined;
  // In a live match (or once someone leaves a 2-seat game) the lobby can't
  // continue — close it for everyone. For a still-open multi-seat lobby we'd
  // just drop the member; with capacity 2 that's the same as closing.
  if (lobby.status !== 'open' || lobby.members.length <= 1) {
    closeLobby(lobby, `${conn.name} left.`, conn);
    return;
  }
  lobby.members = lobby.members.filter(m => m.conn !== conn);
  pushLobbyUpdate(lobby);
  broadcastLobbies();
}

// ─── in-match routing ────────────────────────────────────────────────────────

function handleSubmit(conn: ClientConn, action: Extract<ClientMsg, { t: 'submit' }>['action']): void {
  const lobby = currentLobby(conn);
  const member = lobby?.members.find(m => m.conn === conn);
  if (!lobby?.host || !member?.playerId) return;
  lobby.host.submit(member.playerId, action);
}

function handleProbe(conn: ClientConn, reqId: number, action: Extract<ClientMsg, { t: 'probe' }>['action']): void {
  const lobby = currentLobby(conn);
  const member = lobby?.members.find(m => m.conn === conn);
  if (!lobby?.host || !member?.playerId) return void send(conn, { t: 'probeResult', reqId, result: 'Not in a match.' });
  send(conn, { t: 'probeResult', reqId, result: lobby.host.probe(member.playerId, action) });
}

// ─── consent takeback ("undo") ─────────────────────────────────────────────────
// A seat asks to rewind ITS last action; the server routes the offer to the
// opponent and only rewinds on ACCEPT. The rewind resync streams back to both
// seats through the ordinary seat feed (MatchHost.takeback → the host's commit),
// so the redaction boundary is untouched. Consent covers the hidden-info caveat:
// rewinding an action that revealed hidden info is allowed only because the
// opponent agreed to it (v1 caveat — see docs/DEFERRED-STRENGTHENING.md item 6a).

function handleRequestTakeback(conn: ClientConn): void {
  const lobby = currentLobby(conn);
  const member = lobby?.members.find(m => m.conn === conn);
  if (!lobby?.host || !member?.playerId) return;
  if (lobby.pendingTakeback) return void send(conn, { t: 'error', message: 'A takeback request is already pending.' });
  // Local legal undo (Arena-style, deferred-strengthening item 6b): when the
  // requester's last root action was information-neutral and consequence-free
  // (the session PROVES it — e.g. untapping a land whose mana is unspent), it
  // rewinds INSTANTLY: no consent modal, and available even when the lobby
  // disabled consent takebacks (there is nothing to consent to — the opponent
  // observed no consequence). Everything else falls through to consent.
  if (lobby.host.localUndo(member.playerId)) {
    return void send(conn, { t: 'takebackResolved', accepted: true });
  }
  if (!lobby.allowTakebacks) return void send(conn, { t: 'error', message: 'Takebacks are disabled for this table.' });
  if (!lobby.host.canTakeback(member.playerId)) return void send(conn, { t: 'error', message: 'Nothing to take back yet.' });
  lobby.pendingTakeback = member.playerId;
  // route the consent prompt to the opponent(s)
  for (const other of lobby.members) {
    if (other !== member && !other.disconnected && other.playerId) {
      send(other.conn, { t: 'takebackOffer', from: member.conn.name });
    }
  }
}

function handleRespondTakeback(conn: ClientConn, accept: boolean): void {
  const lobby = currentLobby(conn);
  const member = lobby?.members.find(m => m.conn === conn);
  if (!lobby?.host || !member?.playerId || !lobby.pendingTakeback) return;
  const requesterId = lobby.pendingTakeback;
  if (member.playerId === requesterId) return; // only the OPPONENT may answer
  lobby.pendingTakeback = undefined;
  const requester = lobby.members.find(m => m.playerId === requesterId);
  const rewound = accept ? lobby.host.takeback(requesterId) : null;
  // Tell the requester the verdict; on accept the rewind itself already streamed
  // to both seats as a seatEvent (cause type TAKEBACK).
  if (requester && !requester.disconnected) {
    send(requester.conn, { t: 'takebackResolved', accepted: accept && rewound !== null });
  }
}

// ─── disconnect / resume ───────────────────────────────────────────────────────

/** A socket closed. In a LIVE match, don't kill it — hold the seat open for the
 *  grace window so the player can reconnect and resume; only tear down if they
 *  never return. Anywhere else (an open lobby, no lobby) it's an ordinary leave. */
function handleDisconnect(conn: ClientConn): void {
  const lobby = currentLobby(conn);
  if (!lobby) return; // not in any lobby — nothing to hold or tear down
  const member = lobby.members.find(m => m.conn === conn);
  // No member for this conn ⇒ it was already SUPERSEDED (the seat resumed onto a
  // new connection and this is the old socket's late close). Ignore it — acting
  // would wrongly tear down the freshly-rebound live match.
  if (!member) return;
  if (lobby.status === 'in-progress' && lobby.host && member.playerId && member.seatToken) {
    member.disconnected = true;
    lobby.host.detach(member.playerId); // stop sending at the dead socket
    // tell the opponent (non-fatal seat error → a toast, not the death screen)
    for (const other of lobby.members) {
      if (other !== member && !other.disconnected && other.playerId) {
        send(other.conn, { t: 'seatEvent', event: {
          kind: 'error',
          action: NOTICE_ACTION,
          message: `${member.conn.name} disconnected — holding the match open for them to reconnect…`,
        } });
      }
    }
    pushLobbyUpdate(lobby);
    member.graceTimer = setTimeout(() => {
      // never came back — end it for everyone still here
      closeLobby(lobby, `${member.conn.name} did not reconnect.`);
    }, GRACE_MS);
    return; // keep the member/lobby/token alive for resume
  }
  leaveLobby(conn);
}

function resumeMatch(conn: ClientConn, msg: Extract<ClientMsg, { t: 'resume' }>): void {
  const fail = (reason: string): void => void send(conn, { t: 'resumeFailed', reason });
  const entry = tokens.get(msg.seatToken);
  if (!entry || entry.lobbyId !== msg.matchId) return fail('This match is no longer available.');
  const lobby = lobbies.get(entry.lobbyId);
  if (!lobby?.host || lobby.status !== 'in-progress') return fail('The match has ended.');
  const member = lobby.members.find(m => m.playerId === entry.playerId);
  if (!member) return fail('Seat not found.');
  if (currentLobby(conn)) leaveLobby(conn); // shed any stale lobby this conn held

  // Adopt this connection as the seat's live socket. Preserve the display name.
  if (member.graceTimer) { clearTimeout(member.graceTimer); member.graceTimer = undefined; }
  conn.name = member.conn.name;
  member.conn = conn;
  member.disconnected = false;
  conn.lobbyId = lobby.id;

  const game = getGameModule(lobby.gameId)!;
  const missed = lobby.host.rebind(entry.playerId, event => send(conn, { t: 'seatEvent', event }), msg.haveEvents);
  const snap = lobby.host.snapshot(entry.playerId);
  send(conn, {
    t: 'resumed',
    gameId: lobby.gameId,
    matchId: lobby.id,
    seat: entry.playerId,
    playerIds: game.seatIds.slice(0, lobby.members.length),
    seed: lobby.matchSeed ?? lobby.seed ?? '',
    view: snap.view,
    actions: snap.actions,
    missed,
    allowTakebacks: lobby.allowTakebacks,
  });
  // let the opponent know the seat is back (non-fatal toast)
  for (const other of lobby.members) {
    if (other !== member && !other.disconnected && other.playerId) {
      send(other.conn, { t: 'seatEvent', event: {
        kind: 'error',
        action: NOTICE_ACTION,
        message: `${member.conn.name} reconnected.`,
      } });
    }
  }
  pushLobbyUpdate(lobby);
}

// ─── message dispatch ────────────────────────────────────────────────────────

function handleMessage(conn: ClientConn, raw: string): void {
  let msg: ClientMsg;
  try {
    msg = JSON.parse(raw) as ClientMsg;
  } catch {
    return void send(conn, { t: 'error', message: 'Malformed message.' });
  }
  switch (msg.t) {
    case 'hello':
      conn.name = String(msg.name || '').trim().slice(0, 40) || conn.name;
      send(conn, { t: 'lobbies', lobbies: openLobbies() });
      break;
    case 'listLobbies':
      send(conn, { t: 'lobbies', lobbies: openLobbies() });
      break;
    case 'createLobby': createLobby(conn, msg); break;
    case 'joinLobby': joinLobby(conn, msg); break;
    case 'resume': resumeMatch(conn, msg); break;
    case 'setDeck': setDeck(conn, msg.deck); break;
    case 'setReady': setReady(conn, msg.ready); break;
    case 'leaveLobby': leaveLobby(conn); break;
    case 'submit': handleSubmit(conn, msg.action); break;
    case 'probe': handleProbe(conn, msg.reqId, msg.action); break;
    case 'requestTakeback': handleRequestTakeback(conn); break;
    case 'respondTakeback': handleRespondTakeback(conn, msg.accept); break;
    default:
      send(conn, { t: 'error', message: `Unknown message '${(msg as { t: string }).t}'.` });
  }
}

// ─── boot ────────────────────────────────────────────────────────────────────

// ─── HTTP: /healthz status only ───────────────────────────────────────────────
// Separation of concerns: this is a use-case-agnostic MATCH server — game traffic
// only. It speaks the WebSocket protocol and answers a `/healthz` liveness probe;
// it has ZERO knowledge of any client build. Serving the static app is somebody
// else's job (a front door like Caddy in production, or Vite dev/preview locally
// — see docs/RUN-REMOTE.md). WS upgrades never reach this handler — the
// WebSocketServer intercepts them; every plain HTTP request that isn't /healthz
// gets a 404.
function healthJson(res: import('node:http').ServerResponse): void {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    ok: true, service: 'card-game-server', games: listGames(),
    openLobbies: openLobbies().length, connections: conns.size,
  }));
}

const httpServer = createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0]!;
  if (url === '/healthz') return healthJson(res);
  res.writeHead(404); res.end('Not found');
});

const wss = new WebSocketServer({ server: httpServer });

wss.on('connection', ws => {
  const conn: ClientConn = { id: mkId('conn'), name: 'Player', ws };
  conns.set(conn.id, conn);
  send(conn, { t: 'welcome', connId: conn.id });

  ws.on('message', data => {
    // A throw in here (e.g. the engine rejecting a submit by exception rather
    // than an error return) must NOT crash the process — that would kill every
    // other live match on this server. Contain it, tell the offending client
    // (its match routes this to the table), and stay up.
    try {
      handleMessage(conn, data.toString());
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[card-game-server] error handling message from ${conn.id}:`, err);
      send(conn, { t: 'error', message: `Server error: ${message}` });
    }
  });
  ws.on('close', () => {
    // handleDisconnect holds a LIVE match open for the grace window (resume);
    // an open-lobby/no-lobby drop is an ordinary leave.
    handleDisconnect(conn);
    conns.delete(conn.id);
  });
  ws.on('error', () => {/* close handler does the cleanup */});
});

httpServer.listen(PORT, HOST, () => {
  console.log(`[card-game-server] listening on http://${HOST}:${PORT}  (ws + /healthz only — serve the client separately; see docs/RUN-REMOTE.md; games: ${listGames().map(g => g.id).join(', ')})`);
  if (HOST === 'localhost') console.log('[card-game-server] localhost only — use `npm run start:lan` to expose on the wifi. See docs/RUN-REMOTE.md for cross-internet.');
});
