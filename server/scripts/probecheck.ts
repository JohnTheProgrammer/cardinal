// Proves the client-side probe mechanism: running an action's guard against a
// seat's REDACTED VIEW gives the same verdict as against FULL TRUTH — for that
// seat's own legal actions. This is exactly what MtgRemoteMatch.probe does.
//   npx tsx scripts/probecheck.ts
import { LocalMatchSession } from '../../engine/src/session/index.js';
import { buildMtgState, mtgDsl, MTG_DECKS } from '../../engine/src/dsls/mtg/index.js';

const raw = buildMtgState({
  seed: 'probecheck-1',
  decks: { player_1: [...MTG_DECKS[0]!.cards], player_2: [...MTG_DECKS[1]!.cards] },
  validateDecks: true,
});
const session = new LocalMatchSession({ dsl: mtgDsl, initialState: raw, bots: {} });
const seat = session.seat('player_1');
const seat2 = session.seat('player_2');

// Advance past the opening mulligan so we probe REAL gameplay actions (lands,
// casts, priority) — where MTG's probe use actually lives. Each seat keeps its
// hand by submitting its first offered choice answer until no choice is pending.
for (let guard = 0; guard < 20; guard++) {
  const pending = seat.view().fields.pending_choices as unknown[];
  if (pending.length === 0) break;
  for (const s of [seat, seat2]) {
    const a = s.actions()[0];
    if (a) s.submit(a);
  }
}

const view = seat.view();                    // what the remote client holds
const truth = session.debugTruth();          // full state (client never sees this)
const legal = seat.actions();                // player_1's legal actions

const ctx = { origin: 'external' as const };
const runGuard = (state: unknown, action: any): true | string => {
  const g = mtgDsl.gameActions[action.type]?.guard as
    | ((s: unknown, a: any, c: typeof ctx) => true | string) | undefined;
  return g ? g(state, action, ctx) : true;
};

let failures = 0;
const ok = (c: boolean, l: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

const phase = (view.turnState as { phaseId: string }).phaseId;
const kinds = [...new Set(legal.map(a => a.type))].join(', ');
ok(legal.length > 0, `player_1 in '${phase}' has ${legal.length} legal actions to probe [${kinds}]`);

// (1) every legal action: guard-on-view === guard-on-truth === true
let agree = 0, viewTrue = 0;
for (const a of legal) {
  const onView = runGuard(view, a);
  const onTruth = runGuard(truth, a);
  if (onView === true) viewTrue++;
  if (onView === onTruth) agree++;
}
ok(viewTrue === legal.length, `guard-on-VIEW accepts all ${legal.length} legal actions (${viewTrue})`);
ok(agree === legal.length, `guard-on-view matches guard-on-truth for every action (${agree}/${legal.length})`);

// (2) an ILLEGAL action: guard rejects with a message, computed purely on the view
const bogus = { type: 'CAST_SPELL', playerId: 'player_1', payload: { cardId: '__not_in_hand__' } };
const verdict = runGuard(view, bogus);
ok(typeof verdict === 'string', `illegal CAST_SPELL rejected client-side on the view ("${verdict}")`);

// (3) the redacted view really is redacted (we're not accidentally holding truth)
const viewHidesOpp = JSON.stringify(view).includes('"entityId":""');
const truthDoesNot = !JSON.stringify(truth).includes('"entityId":""');
ok(viewHidesOpp && truthDoesNot, 'view stubs hidden cards; truth does not — probe ran on the redacted projection');

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
