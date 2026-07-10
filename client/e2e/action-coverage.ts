// OFFER-REACHABILITY GUARD (sibling of choice-coverage.ts, which guards choice
// TEMPLATES). This guards ACTION TYPES: every player-facing action type the MTG
// DSL can enumerate must be REACHABLE in the client — either
//   (a) CLAIMED by a registered gesture (claims.ts MTG_GESTURE_CLAIMS), or
//   (b) acknowledged as FALLBACK-ONLY (the generic fallback layer claims '*' —
//       it renders any unclaimed offer as a labeled button, so an unclaimed
//       type is reachable, but we require it to be listed here on purpose so a
//       silently-unreachable action can never slip in unnoticed).
// A type that is enumerable but NEITHER claimed NOR acknowledged turns this red:
// that is exactly the audit gap this whole change closed (PLOT/FORETELL/
// NINJUTSU/TURN_FACE_UP/CAST_PREPARED_SPELL/CHANNEL_MANA were enumerable and
// unreachable). Add a gesture claim, or (rarely) list it in FALLBACK_ONLY.
//   Run:  npx tsx e2e/action-coverage.ts
//
// Scope: MTG only. The claims registry is MTG-specific; Hearthstone and Grand
// Archive have simpler adapters and no claims registry — generalizing the guard
// to them means giving each its own registry, deliberately left for later (see
// the task note). This guard asserts the MTG surface today.
import { mtgDsl } from '@cardinal/engine/dsls/mtg/index.js';
import { MTG_GESTURE_CLAIMS, claimedTypes } from '../src/games/mtg/claims.ts';

/** Action types intentionally reachable ONLY through the generic fallback (no
 *  bespoke gesture). Empty today — every enumerable MTG action has a gesture.
 *  Adding a type here is an explicit "fallback is enough" decision, on record. */
const FALLBACK_ONLY = new Set<string>([]);

const gameActions = (mtgDsl as unknown as { gameActions: Record<string, { enumerate?: unknown; internalOnly?: boolean }> }).gameActions;

// PLAYER-FACING = has an `enumerate` hook and isn't INTERNAL (turn-based events
// like DECLARE_ATTACKERS the client can't dispatch). Event/effect actions
// (DAMAGE_TARGET, DRAW_CARD, …) have no enumerate — never offered to a seat.
const enumerable = Object.entries(gameActions)
  .filter(([, a]) => typeof a.enumerate === 'function' && a.internalOnly !== true)
  .map(([id]) => id)
  .sort();

const claimed = claimedTypes(MTG_GESTURE_CLAIMS);

const byGesture = (type: string): string =>
  MTG_GESTURE_CLAIMS.find(c => c.types.includes(type))?.gesture ?? '';

const unreachable: string[] = [];
let claimedCount = 0, fallbackCount = 0;
for (const type of enumerable) {
  if (claimed.has(type)) { claimedCount++; continue; }
  if (FALLBACK_ONLY.has(type)) { fallbackCount++; continue; }
  unreachable.push(type);
}

console.log(`${enumerable.length} enumerable MTG action types: ${claimedCount} gesture-claimed, ${fallbackCount} fallback-only, ${unreachable.length} UNREACHABLE.`);
console.log('\nClaimed by gesture:');
for (const type of enumerable.filter(t => claimed.has(t))) {
  console.log(`  ${type.padEnd(24)} → ${byGesture(type)}`);
}
if (fallbackCount > 0) {
  console.log('\nFallback-only (acknowledged):');
  for (const type of enumerable.filter(t => FALLBACK_ONLY.has(t))) console.log(`  ${type}`);
}
if (unreachable.length > 0) {
  console.log('\nUNREACHABLE action types (enumerable but no gesture claims them and');
  console.log('they are not acknowledged as fallback-only — they would be silently');
  console.log('unreachable but for the generic fallback; wire a gesture or list them):');
  for (const type of unreachable) console.log('  ' + type);
}
process.exit(unreachable.length > 0 ? 1 : 0);
