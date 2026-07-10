// Headless two-client smoke of the lobby→match bridge. Run against a server on
// :4620:  npx tsx scripts/netcheck.ts
import { WebSocket } from 'ws';
import { MTG_DECKS } from '../../engine/src/dsls/mtg/index.js';
import type { ClientMsg, ServerMsg } from '../src/protocol.js';

const URL = process.env.URL ?? 'ws://localhost:4620';
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

class C {
  ws: WebSocket;
  msgs: ServerMsg[] = [];
  constructor(readonly tag: string) {
    this.ws = new WebSocket(URL);
    this.ws.on('message', d => this.msgs.push(JSON.parse(d.toString())));
  }
  open() { return new Promise<void>(res => this.ws.on('open', () => res())); }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  /** Wait for a message of type t (consuming it), else throw. */
  async expect<T extends ServerMsg['t']>(t: T, ms = 2000): Promise<Extract<ServerMsg, { t: T }>> {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      const i = this.msgs.findIndex(m => m.t === t);
      if (i >= 0) return this.msgs.splice(i, 1)[0] as Extract<ServerMsg, { t: T }>;
      await wait(20);
    }
    throw new Error(`[${this.tag}] timed out waiting for '${t}'; saw: ${this.msgs.map(m => m.t).join(',')}`);
  }
}

let failures = 0;
const ok = (cond: boolean, label: string) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`);
  if (!cond) failures++;
};

async function main() {
  const a = new C('A'), b = new C('B');
  await Promise.all([a.open(), b.open()]);

  a.send({ t: 'hello', name: 'Alice' });
  b.send({ t: 'hello', name: 'Bob' });
  await a.expect('welcome'); await b.expect('welcome');
  await a.expect('lobbies'); await b.expect('lobbies');

  a.send({ t: 'createLobby', name: 'Test table', gameId: 'mtg', deck: { name: 'Blue', cards: [...MTG_DECKS[0]!.cards] } });
  const joined = await a.expect('lobbyJoined');
  ok(joined.lobby.status === 'open' && joined.lobby.slots.length === 1, 'A created lobby, 1 slot');

  b.send({ t: 'listLobbies' });
  const list = await b.expect('lobbies');
  ok(list.lobbies.length === 1 && list.lobbies[0]!.name === 'Test table', 'B sees the open lobby in browse list');

  b.send({ t: 'joinLobby', lobbyId: joined.lobby.id, deck: { name: 'Red', cards: [...MTG_DECKS[1]!.cards] } });
  const bJoined = await b.expect('lobbyJoined');
  ok(bJoined.lobby.slots.length === 2, 'B joined, lobby now 2 slots');
  const aUpd = await a.expect('lobbyUpdate');
  ok(aUpd.lobby.slots.length === 2, 'A notified of B joining');

  a.send({ t: 'setReady', ready: true });
  await a.expect('lobbyUpdate');
  b.send({ t: 'setReady', ready: true });

  const aStart = await a.expect('matchStart');
  const bStart = await b.expect('matchStart');
  ok(aStart.seat === 'player_1' && bStart.seat === 'player_2', 'seats assigned player_1 / player_2');
  const aView = aStart.view as { players: string[]; turnState: { phaseId: string } };
  ok(Array.isArray(aView.players) && aView.players.length === 2, 'matchStart view has 2 players');
  ok(aStart.actions.length > 0, `P1 has starting actions (${aStart.actions.length})`);
  ok(bStart.actions.length === 0, 'P2 has no actions at start (not their priority)');

  // hidden-truth check: player_1's view must NOT reveal player_2's hand cards
  const p2handStubbed = JSON.stringify(aStart.view).includes('"entityId":""');
  ok(p2handStubbed, 'opponent hidden zones are stubbed in the redacted view');

  // P1 acts: submit the first offered action; both seats should get a seatEvent
  a.send({ t: 'submit', action: aStart.actions[0]! });
  const aEvt = await a.expect('seatEvent');
  const bEvt = await b.expect('seatEvent');
  ok(aEvt.event.kind === 'update', `A got a settled step (${aEvt.event.kind})`);
  ok(bEvt.event.kind === 'update', 'B got the same step on their seat');

  // illegal submit → server rejects with a seat error, state intact
  a.send({ t: 'submit', action: { type: 'NONSENSE_ACTION', playerId: 'player_1', payload: {} } });
  const err = await a.expect('seatEvent');
  ok(err.event.kind === 'error', 'illegal submit returns a seat error, not a crash');

  // B leaving closes the match for A
  b.send({ t: 'leaveLobby' });
  const closed = await a.expect('lobbyClosed');
  ok(!!closed.reason, `A told the match closed ("${closed.reason}")`);

  a.ws.close(); b.ws.close();
  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
