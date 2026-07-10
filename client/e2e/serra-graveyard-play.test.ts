// Real-engine proof of the "play from a non-hand zone" client work. The client
// derives every play affordance from the host's offer list; a graveyard recast
// (Serra Paragon / Lurrus), a land-from-graveyard (Crucible), or a play-from-
// exile/impulse card arrives as a CAST_SPELL/PLAY_LAND whose cardId lives OFF
// the hand. The old hand-anchored render dropped it silently. This asserts:
//   1. the engine enumerates such an off-hand play offer (here: a Serra Paragon
//      graveyard recast, method 'paragon', for a card sitting in the graveyard);
//   2. the client's ZONE-AGNOSTIC helpers surface it — hasPlayOffer(id) is true
//      and playOffersIn(graveyard) contains it — so the zone chip glows and the
//      browser makes the card clickable; and
//   3. the card is NOT in hand, confirming the old syncHand-only path missed it.
//   Run:  npx tsx e2e/serra-graveyard-play.test.ts
import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { mtgDsl, buildMtgState, RED_AGGRO, BLUE_TEMPO } from '@cardinal/engine/dsls/mtg/index.js';
import { hasPlayOffer, playOffersIn } from '../src/games/mtg/engine.ts';

const P1 = 'player_1', P2 = 'player_2';
let failures = 0;
const ok = (c: boolean, l: string): void => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

const raw = buildMtgState({ seed: 'serra-1', decks: { [P1]: [...RED_AGGRO], [P2]: [...BLUE_TEMPO] }, validateDecks: true });
const session = new LocalMatchSession({ dsl: mtgDsl, initialState: raw, bots: {}, maxBotActions: 5000 });

// keep opening hands so the game enters play
for (let i = 0; i < 12; i++) {
  let acted = false;
  for (const pid of [P1, P2]) {
    const keep = session.seat(pid).actions().find(a => a.type === 'SUBMIT_CHOICE'
      && ((a.payload as { answer?: { mulligan?: unknown } })?.answer?.mulligan !== true));
    if (keep) { session.seat(pid).submit(keep); acted = true; }
  }
  if (!acted) break;
}

// advance P1's turn to a main phase (both players pass priority through upkeep/draw)
const stateOf = (): { turnState: { phaseId: string } } => (session as unknown as { state: { turnState: { phaseId: string } } }).state;
for (let i = 0; i < 20 && !/main/.test(stateOf().turnState.phaseId); i++) {
  let acted = false;
  for (const pid of [P1, P2]) {
    const pass = session.seat(pid).actions().find(a => a.type === 'EXCHANGE_PRIORITY');
    if (pass) { session.seat(pid).submit(pass); acted = true; }
  }
  if (!acted) break;
}
ok(/main/.test(stateOf().turnState.phaseId), `reached a main phase (${stateOf().turnState.phaseId})`);

// inject a post-cast board: a live Serra Paragon + untapped Islands for mana +
// a MV<=3 permanent (Spectral Sailor, {U}) sitting in P1's GRAVEYARD.
let sailorId = '';
session.debugMutate((draft: { fields: Record<string, Record<string, { id: string; entityId: string; counters?: Record<string, unknown>; tapped?: boolean }[]>> }) => {
  const take = (): { id: string; entityId: string; counters?: Record<string, unknown>; tapped?: boolean } =>
    draft.fields.hand[P1]!.pop() ?? draft.fields.deck[P1]!.pop()!;
  const serra = take(); serra.entityId = 'serra_paragon'; serra.counters = { enteredOnTurn: -5 }; serra.tapped = false;
  draft.fields.battlefield[P1]!.push(serra);
  for (let i = 0; i < 3; i++) { const land = take(); land.entityId = 'island'; land.tapped = false; land.counters = {}; draft.fields.battlefield[P1]!.push(land); }
  const sailor = take(); sailor.entityId = 'spectral_sailor'; sailor.counters = {}; sailorId = sailor.id;
  draft.fields.graveyard[P1]!.push(sailor);
});
ok(sailorId !== '', 'injected a Spectral Sailor into P1 graveyard + Serra Paragon on the battlefield');

const actions = session.seat(P1).actions();

// 1. engine offers the graveyard recast (method 'paragon') for the GY card
const paragonOffer = actions.find(a => a.type === 'CAST_SPELL'
  && (a.payload as { cardId?: string })?.cardId === sailorId
  && (a.payload as { method?: string })?.method === 'paragon');
ok(!!paragonOffer, "engine enumerates a CAST_SPELL(method:'paragon') for the graveyard card");

// 2. the client's zone-agnostic helpers surface it (chip glow + clickable face)
ok(hasPlayOffer(actions, sailorId), 'client hasPlayOffer() is true for the graveyard card (drives the chip glow / clickable face)');
const gy = (session.seat(P1).view() as { fields: { graveyard: Record<string, { id: string }[]> } }).fields.graveyard[P1] ?? [];
ok(playOffersIn(actions, gy).has(sailorId), 'client playOffersIn(graveyard) contains it (the zone browser makes it pickable)');

// 3. it is NOT in hand — the old syncHand-only render dropped it
const hand = (session.seat(P1).view() as { fields: { hand: Record<string, { id: string }[]> } }).fields.hand[P1] ?? [];
ok(!hand.some(c => c.id === sailorId), 'the card is not in hand (confirms the old hand-anchored affordance would have missed it)');

// the payload round-trips method intact (the client echoes the offer object verbatim)
ok((paragonOffer?.payload as { method?: string })?.method === 'paragon', "the offer carries method:'paragon' for the host to honor");

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
