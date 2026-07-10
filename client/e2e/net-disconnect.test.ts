// Proves the mid-match connection-loss fix: when the socket drops (server dies)
// or the opponent leaves, the LIVE match's seat is notified — instead of the
// event vanishing into the destroyed setup shell (the "click Pass forever with
// no indication" freeze). Also proves a submit onto a dead socket surfaces an
// error every time, not just once.
//
// Needs a server on :4620 that this script can kill:
//   the runner (net-disconnect.sh / the Bash harness) starts one and sets URL.
import { ServerConnection } from '../src/net/connection';
import type { RemoteSeat } from '../src/net/remoteSeat';
import { MTG_DECKS } from '@cardinal/engine/dsls/mtg/index.js';

const URL = process.env.URL ?? 'ws://localhost:4620';
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
let failures = 0;
const ok = (c: boolean, l: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

/** Raw ws opponent — just enough to fill the lobby and ready up. */
function rawOpponent(lobbyId: string): { ready(): void; leave(): void; close(): void; open: Promise<void> } {
  const ws = new WebSocket(URL);
  const open = new Promise<void>(res => { ws.onopen = () => res(); });
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data as string);
    if (m.t === 'welcome') ws.send(JSON.stringify({ t: 'hello', name: 'Bob' }));
  };
  const send = (m: unknown) => ws.send(JSON.stringify(m));
  return {
    ready: () => { send({ t: 'joinLobby', lobbyId, deck: { name: 'Red', cards: [...MTG_DECKS[1]!.cards] } }); setTimeout(() => send({ t: 'setReady', ready: true }), 200); },
    leave: () => send({ t: 'leaveLobby' }),
    close: () => ws.close(),
    open,
  };
}

/** Drive one ServerConnection from connect → a started match; resolve its seat. */
async function hostToMatch(name: string): Promise<{ conn: ServerConnection; seat: RemoteSeat; events: any[]; opp: ReturnType<typeof rawOpponent> }> {
  const conn = new ServerConnection(URL, name);
  const events: any[] = [];
  let opp: ReturnType<typeof rawOpponent> | undefined;
  const started = new Promise<RemoteSeat>((resolve) => {
    conn.handlers.onOpen = () => conn.createLobby('Table', 'mtg', { name: 'Blue', cards: [...MTG_DECKS[0]!.cards] });
    conn.handlers.onLobbyJoined = (lobby) => {
      conn.setReady(true);
      opp = rawOpponent(lobby.id);
      opp.open.then(() => opp!.ready());
    };
    conn.handlers.onMatchStart = (info) => {
      info.remote.onEvent(e => events.push(e)); // subscribe the seat's stream
      resolve(info.remote);
    };
  });
  conn.connect();
  const seat = await Promise.race([
    started,
    wait(4000).then(() => { throw new Error(`${name}: match never started`); }),
  ]);
  return { conn, seat, events, opp: opp! };
}

async function main() {
  // ── scenario A: opponent leaves mid-match → live seat is told (lobbyClosed) ─
  {
    const { conn, seat, events, opp } = await hostToMatch('Alice');
    ok(!!seat, 'match started; host holds a RemoteSeat');
    ok(events.length === 0, 'no error events while both players are present');
    opp.leave();
    await wait(400);
    const err = events.find(e => e.kind === 'fatal');
    ok(!!err, 'seat received a FATAL (terminal) event when the opponent left');
    ok(/ended|left|match/i.test(err?.message ?? ''), `leave message explains the match ended ("${err?.message}")`);
    conn.disconnect();
    await wait(100);
  }

  // ── scenario B: server dies mid-match → onclose reaches the live seat ──────
  {
    const { conn, seat, events } = await hostToMatch('Carol');
    ok(!!seat, 'second match started');
    ok(events.length === 0, 'no error events while the connection is healthy');
    // Kill the server out from under the match. Guard the PID: a NaN/0 would
    // signal our OWN process group (process.kill(0, …)) and nuke the test.
    const serverPid = Number(process.env.SERVER_PID);
    if (!Number.isInteger(serverPid) || serverPid <= 1) throw new Error(`refusing to kill bogus SERVER_PID=${process.env.SERVER_PID}`);
    process.kill(serverPid, 'SIGKILL');
    await wait(600);
    const dropErr = events.find(e => e.kind === 'fatal');
    ok(!!dropErr, 'seat received a FATAL (terminal) event when the connection dropped');
    ok(/connection/i.test(dropErr?.message ?? ''), `drop message mentions the connection ("${dropErr?.message}")`);

    // A submit onto the dead socket must ALSO surface (every time, not one-shot).
    const before = events.length;
    seat.submit({ type: 'EXCHANGE_PRIORITY', playerId: 'player_1', payload: {} } as any);
    seat.submit({ type: 'EXCHANGE_PRIORITY', playerId: 'player_1', payload: {} } as any);
    await wait(50);
    ok(events.length - before === 2, 'each disconnected submit surfaces its own error (returning-user clicks are never silent)');
    conn.disconnect();
  }

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
