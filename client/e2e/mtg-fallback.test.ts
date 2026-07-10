// FALLBACK-EXERCISE TEST (owner-requested) + the fallback layer's regression.
// For each of the six late-added MTG action types, build a real engine state
// where the host ENUMERATES that action, then prove:
//   1. under the FULL claims registry it is CLAIMED (a bespoke gesture owns it,
//      so it is NOT in the fallback set); and
//   2. with those six gestures STRIPPED from the registry, the offer drops to
//      the generic fallback (unclaimedOffers surfaces it), the fallback gives it
//      a non-empty label, and — the real reachability proof — the host ACCEPTS
//      the offer the fallback would submit.
// (2) is what a brand-new action type looks like the day before anyone writes
// its gesture: reachable and labeled through the fallback alone.
//   Run:  npx tsx e2e/mtg-fallback.test.ts
import { makeState, mtgCard, availableActions, dispatch, mtgDsl } from '@cardinal/engine/dsls/mtg/tests/harness.js';
import type { GameAction } from '@cardinal/engine/engine/types.js';
import { MTG_GESTURE_CLAIMS, SIX_FALLBACK_TYPES, claimsWithout, unclaimedOffers } from '../src/games/mtg/claims.ts';
import { fallbackLabel, fallbackSubjectId } from '../src/games/mtg/engine.ts';

let failures = 0;
const ok = (c: boolean, l: string): void => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

const stripped = claimsWithout(SIX_FALLBACK_TYPES); // the six gestures removed
const P = 'player_1';

/** Build state → enumerate P's offers of `type` → run the two-tier proof. */
function exercise(label: string, type: string, state: unknown, expectSubject: boolean): void {
  const actions = availableActions(mtgDsl, state as never, P) as GameAction[];
  const offers = actions.filter(a => a.type === type);
  ok(offers.length > 0, `${label}: host enumerates ${type} (${offers.length} offer(s))`);
  if (offers.length === 0) return;

  // (1) full registry → the type is claimed, so NOT in the fallback set.
  const fullFallback = unclaimedOffers(actions, MTG_GESTURE_CLAIMS);
  ok(!fullFallback.some(a => a.type === type), `${label}: ${type} is gesture-claimed under the full registry (not fallback)`);

  // (2) stripped registry → the offer drops to the fallback, labeled + accepted.
  const strippedFallback = unclaimedOffers(actions, stripped);
  const fb = strippedFallback.filter(a => a.type === type);
  ok(fb.length === offers.length, `${label}: ${type} becomes UNCLAIMED when its gesture is stripped (reaches the fallback)`);

  const label0 = fallbackLabel(state as never, offers[0]!);
  ok(label0.trim().length > 0, `${label}: fallback labels it → "${label0}"`);
  const subjectId = fallbackSubjectId(offers[0]!);
  ok(expectSubject ? subjectId !== '' : subjectId === '',
    `${label}: fallback subject ${expectSubject ? `resolves ("${subjectId}")` : 'is player-level (no card)'}`);

  // reachability: the host ACCEPTS the very offer the fallback submits.
  const res = dispatch(mtgDsl, state as never, offers[0]! as never) as { error?: string };
  ok(res.error === undefined, `${label}: host accepts the fallback's submit${res.error ? ` (got: ${res.error})` : ''}`);
}

// ── PLOT_CARD: a plottable card in hand, own main phase, mana for the cost ────
exercise('plot', 'PLOT_CARD', makeState({
  activePlayerId: P, phaseId: 'main1', priority: P,
  floating: { [P]: 'BBGG', player_2: '' },
  hand: { [P]: [mtgCard('plt', 'pillage_the_bog')], player_2: [] },
} as never), true);

// ── FORETELL_CARD: a foretellable card in hand, own turn, {2} available ───────
exercise('foretell', 'FORETELL_CARD', makeState({
  activePlayerId: P, phaseId: 'main1', priority: P,
  floating: { [P]: 'RRRR', player_2: '' },
  hand: { [P]: [mtgCard('dbf', 'delayed_blast_fireball')], player_2: [] },
} as never), true);

// ── NINJUTSU: a ninja in hand + an unblocked attacker, declare-blockers step ──
const unblocked = { ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: true, attacking: true, attackTarget: '', damage: 0 } };
exercise('ninjutsu', 'NINJUTSU', makeState({
  activePlayerId: P, phaseId: 'combat_blockers', priority: P,
  floating: { [P]: 'UUBB', player_2: '' },
  hand: { [P]: [mtgCard('shin', 'fallen_shinobi')], player_2: [] },
  battlefield: { [P]: [unblocked], player_2: [] },
} as never), true);

// ── TURN_FACE_UP: a face-down creature permanent, mana for its real cost ──────
const faceDown = { ...mtgCard('fd', 'grizzly_bears'), counters: { faceDown: true } };
exercise('turn-face-up', 'TURN_FACE_UP', makeState({
  activePlayerId: P, phaseId: 'main1', priority: P,
  floating: { [P]: 'GGGG', player_2: '' },
  battlefield: { [P]: [faceDown], player_2: [] },
} as never), true);

// ── CAST_PREPARED_SPELL: a prepared permanent + a legal target on the field ───
const prepared = { ...mtgCard('sky', 'skycoach_conductor'), counters: { prepared: true } };
exercise('cast-prepared', 'CAST_PREPARED_SPELL', makeState({
  activePlayerId: P, phaseId: 'main1', priority: P,
  floating: { [P]: 'UUUUUU', player_2: '' },
  battlefield: { [P]: [prepared, mtgCard('tgt', 'grizzly_bears')], player_2: [] },
} as never), true);

// ── CHANNEL_MANA: a live Channel permission on the player (player-level) ───────
const channelState = makeState({
  activePlayerId: P, phaseId: 'main1', priority: P, hand: { [P]: [], player_2: [] },
} as never) as { effects: unknown[] };
channelState.effects = [{ instanceId: 'ch', sourceInstanceId: 'x', sourceTemplateId: 'channel', kind: 'permission', key: 'channel', targetId: P, order: 0 }];
exercise('channel-mana', 'CHANNEL_MANA', channelState, false);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
