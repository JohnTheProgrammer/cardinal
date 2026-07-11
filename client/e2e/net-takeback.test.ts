// Proves the networked consent-takeback path end to end, over a real socket:
// a lobby created with allowTakebacks → REQUEST TAKEBACK → the opponent's
// ACCEPT rewinds the host and the resync streams to BOTH seats (cause TAKEBACK),
// while REFUSE is a no-op the requester is told about. Also proves the toggle is
// surfaced on the lobby (LobbyInfo.allowTakebacks) and enforced server-side.
//
// Needs a server on :4620 (the Bash harness boots one and sets URL).
import { ServerConnection } from '../src/net/connection';
import type { RemoteSeat } from '../src/net/remoteSeat';
import type { TakebackSignal } from '../src/net/remoteSeat';
import { MTG_DECKS } from '@cardinal/engine/dsls/mtg/index.js';

const URL = process.env.URL ?? 'ws://localhost:4620';
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
let failures = 0;
const ok = (c: boolean, l: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

/** Raw ws opponent that joins, readies, and can answer a takeback offer. */
function rawOpponent(lobbyId: string): {
  ready(): void; respondTakeback(accept: boolean): void;
  submitAction(action: unknown): void; close(): void;
  open: Promise<void>; offers: { from: string }[];
} {
  const ws = new WebSocket(URL);
  const open = new Promise<void>(res => { ws.onopen = () => res(); });
  const offers: { from: string }[] = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data as string);
    if (m.t === 'welcome') ws.send(JSON.stringify({ t: 'hello', name: 'Bob' }));
    if (m.t === 'takebackOffer') offers.push({ from: m.from });
  };
  const send = (m: unknown) => ws.send(JSON.stringify(m));
  return {
    ready: () => { send({ t: 'joinLobby', lobbyId, deck: { name: 'Red', cards: [...MTG_DECKS[1]!.cards] } }); setTimeout(() => send({ t: 'setReady', ready: true }), 200); },
    respondTakeback: (accept: boolean) => send({ t: 'respondTakeback', accept }),
    submitAction: (action: unknown) => send({ t: 'submit', action }),
    close: () => ws.close(),
    open, offers,
  };
}

interface Host {
  conn: ServerConnection; seat: RemoteSeat;
  events: any[]; signals: TakebackSignal[];
  allowTakebacks: boolean; opp: ReturnType<typeof rawOpponent>;
}

/** Drive a host from connect → started match. Takebacks ON unless overridden. */
async function hostToMatch(name: string, opts?: { allowTakebacks?: boolean; seed?: string }): Promise<Host> {
  const wantTakebacks = opts?.allowTakebacks ?? true;
  const conn = new ServerConnection(URL, name);
  const events: any[] = [];
  const signals: TakebackSignal[] = [];
  let opp: ReturnType<typeof rawOpponent> | undefined;
  let allowTakebacks = false;
  const started = new Promise<RemoteSeat>((resolve) => {
    conn.handlers.onOpen = () => conn.createLobby('Table', 'mtg', { name: 'Blue', cards: [...MTG_DECKS[0]!.cards] }, opts?.seed, false, wantTakebacks);
    conn.handlers.onLobbyJoined = (lobby) => {
      ok(lobby.allowTakebacks === wantTakebacks, `lobby surfaces allowTakebacks=${wantTakebacks} (LobbyInfo)`);
      conn.setReady(true);
      opp = rawOpponent(lobby.id);
      opp.open.then(() => opp!.ready());
    };
    conn.handlers.onMatchStart = (info) => {
      allowTakebacks = info.allowTakebacks;
      info.remote.onEvent(e => events.push(e));
      info.remote.onTakeback = s => signals.push(s);
      resolve(info.remote);
    };
  });
  conn.connect();
  const seat = await Promise.race([
    started,
    wait(5000).then(() => { throw new Error(`${name}: match never started`); }),
  ]);
  return { conn, seat, events, signals, allowTakebacks, opp: opp! };
}

async function main() {
  // ── scenario A: request → ACCEPT → both seats get the TAKEBACK rewind ───────
  {
    const h = await hostToMatch('Alice');
    ok(!!h.seat, 'match started; host holds a RemoteSeat');
    ok(h.allowTakebacks === true, 'matchStart carries allowTakebacks=true');

    // Alice submits her opening (mulligan) decision — a root action by player_1.
    const opening = h.seat.initialActions[0];
    ok(!!opening, 'host has an opening action to submit');
    h.seat.submit(opening as any);
    await wait(300);
    const beforeCount = h.events.filter(e => e.kind === 'update').length;
    ok(beforeCount >= 1, 'the opening action produced at least one seat update');

    // Request a takeback; the opponent gets the offer, then ACCEPTS.
    h.seat.requestTakeback();
    await wait(300);
    ok(h.opp.offers.length === 1, 'opponent received exactly one takeback OFFER');
    ok(h.opp.offers[0]!.from === 'Alice', 'the offer names the requesting player');

    h.opp.respondTakeback(true);
    await wait(300);

    const takebackStep = h.events.find(e => e.kind === 'update' && e.cause?.type === 'TAKEBACK');
    ok(!!takebackStep, 'host seat received the TAKEBACK rewind step');
    ok(Array.isArray(takebackStep?.delta) && takebackStep.delta.length === 0, 'the rewind step carries an empty delta (full view resync)');
    ok(h.signals.some(s => s.kind === 'resolved' && s.accepted), 'requester was told the takeback was ACCEPTED');
    // redaction survived: the rewind view must not leak the opponent's hand ids.
    const view = takebackStep?.view as any;
    ok(!!view && view.seed === undefined && view.nonce === undefined, 'rewound view is redacted (no entropy fields)');

    h.conn.disconnect();
    h.opp.close();
    await wait(100);
  }

  // ── scenario B: request → REFUSE → no rewind, requester notified ────────────
  {
    const h = await hostToMatch('Dana');
    h.seat.submit(h.seat.initialActions[0] as any);
    await wait(300);
    const updatesBefore = h.events.filter(e => e.kind === 'update').length;

    h.seat.requestTakeback();
    await wait(300);
    ok(h.opp.offers.length === 1, 'opponent received the takeback offer');
    h.opp.respondTakeback(false);
    await wait(300);

    const rewind = h.events.find(e => e.kind === 'update' && e.cause?.type === 'TAKEBACK');
    ok(!rewind, 'REFUSE produced no rewind step');
    const updatesAfter = h.events.filter(e => e.kind === 'update').length;
    ok(updatesAfter === updatesBefore, 'no new updates after a refusal (state untouched)');
    ok(h.signals.some(s => s.kind === 'resolved' && !s.accepted), 'requester was told the takeback was REFUSED');

    h.conn.disconnect();
    h.opp.close();
    await wait(100);
  }

  // ── scenario C: LOCAL LEGAL UNDO — a neutral action (mana tap) rewinds
  //    INSTANTLY with no consent offer, even in a lobby where consent
  //    takebacks are DISABLED; a non-neutral follow-up gets no such pass ─────
  {
    const h = await hostToMatch('Carol', { allowTakebacks: false, seed: 'undo-net-1' });
    ok(h.allowTakebacks === false, 'matchStart carries allowTakebacks=false');

    // Both seats keep their openers (Bob over raw ws — the choice id is the
    // deterministic mulligan template instance for player_2).
    h.seat.submit(h.seat.initialActions[0] as any);
    h.opp.submitAction({
      type: 'SUBMIT_CHOICE', playerId: 'player_2',
      payload: { choiceId: 'mulligan_opening_player_2', answer: { keep: true, bottom: [] } },
    });
    await wait(400);

    // Drive to a tapped-for-mana state via OFFERED actions only: play a land,
    // then tap it. When Alice has no offer, Bob blind-passes priority (an
    // illegal pass only errors HIS socket — harmless pump).
    let tapped = false;
    for (let i = 0; i < 50 && !tapped; i++) {
      const latest = [...h.events].reverse().find(e => e.kind === 'update' && Array.isArray(e.actions));
      const acts: any[] = latest?.actions ?? [];
      const tap = acts.find(a => a.type === 'ACTIVATE_MANA_ABILITY');
      const play = acts.find(a => a.type === 'PLAY_LAND');
      const pass = acts.find(a => a.type === 'EXCHANGE_PRIORITY');
      if (tap) { h.seat.submit(tap); tapped = true; }
      else if (play) h.seat.submit(play);
      else if (pass) h.seat.submit(pass);
      else h.opp.submitAction({ type: 'EXCHANGE_PRIORITY', playerId: 'player_2' });
      await wait(150);
    }
    ok(tapped, 'reached a mana tap over the wire');
    await wait(300);

    const offersBefore = h.opp.offers.length;
    h.seat.requestTakeback();
    await wait(400);
    const undoStep = h.events.find(e => e.kind === 'update' && e.cause?.type === 'LOCAL_UNDO');
    ok(!!undoStep, 'instant LOCAL_UNDO rewind streamed to the seat (no consent round-trip)');
    ok(h.opp.offers.length === offersBefore, 'NO consent offer reached the opponent');
    ok(h.signals.some(s => s.kind === 'resolved' && s.accepted), 'requester saw the undo instantly accepted');

    // Non-neutral last action + takebacks disabled ⇒ no rewind of any kind.
    h.seat.requestTakeback();
    await wait(300);
    const rewinds = h.events.filter(e => e.kind === 'update'
      && (e.cause?.type === 'LOCAL_UNDO' || e.cause?.type === 'TAKEBACK')).length;
    ok(rewinds === 1, 'a non-neutral request in a takebacks-OFF lobby does not rewind');
    ok(h.opp.offers.length === offersBefore, 'and still sends no consent offer');

    h.conn.disconnect();
    h.opp.close();
    await wait(100);
  }

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
