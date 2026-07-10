// ─── Gesture claims registry ─────────────────────────────────────────────────
// The client renders the acting seat's `availableActions` as affordances. Each
// on-board GESTURE (a hand carry, the cast flow, the permanent ability menu, …)
// consumes a fixed set of ACTION TYPES off that list — the offer filters in
// engine.ts (landPlaysFor, castsFor, abilitiesFor, tapsFor, altPlaysFor, …) are
// exactly those consumers. This registry names each gesture and the action
// types it claims, so the set of CLAIMED types is explicit and auditable.
//
// Anything the host can enumerate whose type is NOT claimed here is UNCLAIMED —
// it would be silently unreachable but for the generic fallback layer (table.ts
// `syncFallback`), which claims '*': it renders any unclaimed offer as a
// labeled, reachable affordance. So the invariant the reachability guard
// (e2e/action-coverage.ts) asserts is: every action type any DSL can enumerate
// is either claimed by a gesture here OR swept up by the fallback.
//
// The list is INJECTABLE (MtgTable takes a claims set): the fallback-exercise
// test strips the six late-added gestures' types (SIX_FALLBACK_TYPES) to prove
// each stays reachable through the fallback alone — a live preview of what a
// brand-new action type looks like before anyone writes its gesture.

import type { GameAction } from './engine';

export interface GestureClaim {
  /** Human name of the gesture/affordance that consumes these types. */
  gesture: string;
  /** Action types this gesture reads off `availableActions`. */
  types: string[];
}

/** The default registry — one entry per bespoke MTG gesture, its `types`
 *  mirroring the corresponding offer filter in engine.ts. */
export const MTG_GESTURE_CLAIMS: GestureClaim[] = [
  // passOffer → the Pass / Resolve button.
  { gesture: 'pass-priority', types: ['EXCHANGE_PRIORITY'] },
  // landPlaysFor → carry a land from hand onto the battlefield.
  { gesture: 'land-play', types: ['PLAY_LAND'] },
  // castsFor / groupCasts → the cast flow (group / X / payment / target stage).
  { gesture: 'cast-spell', types: ['CAST_SPELL'] },
  // altPlaysFor → the hand-card drop picker's non-cast rows.
  { gesture: 'alt-play', types: ['CYCLE_CARD', 'CHANNEL_CARD', 'PLOT_CARD', 'FORETELL_CARD'] },
  // abilitiesFor + the two special battlefield casts → the permanent tap menu.
  { gesture: 'permanent-menu', types: ['ACTIVATE_ABILITY', 'TURN_FACE_UP', 'CAST_PREPARED_SPELL'] },
  // tapsFor + the player-level Channel ability → the mana / payment paths.
  { gesture: 'mana-source', types: ['ACTIVATE_MANA_ABILITY', 'CHANNEL_MANA'] },
  // ninjutsuFrom → the combat-window hand play (return an attacker).
  { gesture: 'ninjutsu', types: ['NINJUTSU'] },
  // choiceAnswersFor / combat staging → the choice overlay + battlefield staging.
  { gesture: 'choice', types: ['SUBMIT_CHOICE'] },
];

/** The six late-added gestures' action types. Stripping these from the registry
 *  drops them to the fallback — the fallback-exercise test's lever, and the
 *  precise set the reachability guard treats as "newly gestured". */
export const SIX_FALLBACK_TYPES = [
  'PLOT_CARD', 'FORETELL_CARD', 'NINJUTSU', 'TURN_FACE_UP', 'CAST_PREPARED_SPELL', 'CHANNEL_MANA',
] as const;

/** The set of action types the given claims consume. */
export function claimedTypes(claims: GestureClaim[] = MTG_GESTURE_CLAIMS): Set<string> {
  const out = new Set<string>();
  for (const c of claims) for (const t of c.types) out.add(t);
  return out;
}

/** A copy of `claims` with `strip` action types removed (and now-empty gesture
 *  entries dropped) — the test-only injection that unclaims a set of types. */
export function claimsWithout(strip: readonly string[], claims: GestureClaim[] = MTG_GESTURE_CLAIMS): GestureClaim[] {
  const drop = new Set(strip);
  return claims
    .map(c => ({ ...c, types: c.types.filter(t => !drop.has(t)) }))
    .filter(c => c.types.length > 0);
}

/** Offers on the seat's action list that NO registered gesture claims — the
 *  fallback set. Fully-composed enumerated actions (the host already resolved
 *  their targets/payment), so the fallback can submit any of them as-is. */
export function unclaimedOffers(actions: GameAction[], claims: GestureClaim[] = MTG_GESTURE_CLAIMS): GameAction[] {
  const claimed = claimedTypes(claims);
  return actions.filter(a => !claimed.has(a.type));
}

/** Resolve the claims set from URL params (client boot):
 *   ?fallbackonly=1        → strip all six late gestures (exercise the fallback)
 *   ?nogesture=A,B         → strip named action types
 *  Absent → the full default registry. */
export function resolveClaims(params: URLSearchParams): GestureClaim[] {
  if (params.get('fallbackonly') === '1') return claimsWithout(SIX_FALLBACK_TYPES);
  const named = params.get('nogesture');
  if (named) return claimsWithout(named.split(',').map(s => s.trim()).filter(Boolean));
  return MTG_GESTURE_CLAIMS;
}
