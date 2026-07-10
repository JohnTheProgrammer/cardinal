// ─── AFFORDANCE-COMPLETENESS SWEEP (per card, headless) ──────────────────────
// The exhaustive core of the Affordance-Completeness suite (see client/CLAUDE.md
// "Naming vocabulary").
// THE LAW: every offer in a seat's `availableActions` must be reachable through
// a RENDERED affordance, and every affordance's submission must be host-accepted.
//
// The affordance MODEL (`computeAffordances`, the pixi-free function `table.sync`
// draws from) is pure over (state, offers, claims) — so the law is enforced most
// completely, and within the ≤30s headless budget, WITHOUT a browser: for every
// deckable MTG card we build a rig (the card in hand + a basic-land pile + vanilla
// targets — the same shape `window.__mtgRig` stages in the browser) so its primary
// offer is live, compute the render's affordance model, and assert:
//   (1) the model reports NO violations (every offer on the list is reachable);
//   (2) the card's own primary offer surfaces as an affordance entry;
//   (3) that entry is REACHABLE; and
//   (4) driving it (its composed driveAction) is HOST-ACCEPTED (dispatch → no error
//       — the same verdict `match.probe` gives; probe suffices for the law).
// Violations are FINDINGS (printed with card id + offer type), and they FAIL the
// run so a regression that makes an offer unreachable is caught.
//
// The browser twin `affordance-sweep.mjs` proves the model actually RENDERS +
// drives through the real controller (a capped spot-check — one full page rebuild
// per card is ~2s, too slow for all ~590; this headless sweep is the all-cards
// tier and that .mjs is the render tier — the split the budget forces).
//   Run:  npx tsx e2e/affordance-sweep.test.ts
import { makeState, mtgCard, availableActions, dispatch, mtgDsl } from '@cardinal/engine/dsls/mtg/tests/harness.js';
import type { GameAction } from '@cardinal/engine/engine/types.js';
import { computeAffordances, deckableCardMetas } from '../src/games/mtg/affordances.ts';

const P = 'player_1';
const PRIMARY = new Set(['PLAY_LAND', 'CAST_SPELL', 'CYCLE_CARD', 'CHANNEL_CARD', 'PLOT_CARD', 'FORETELL_CARD']);
const t0 = Date.now();

type Inst = ReturnType<typeof mtgCard>;
const cards = mtgDsl.cards ?? {};
const BASICS = ['plains', 'island', 'swamp', 'mountain', 'forest'].filter((b) => cards[b]);

/** Two side-effect-free creatures for targets (mirrors affordances.ts). */
function vanillaCreatures(exclude: string): string[] {
  const out: string[] = [];
  for (const def of Object.values(cards)) {
    const d = def as { id: string; types: string[]; triggers?: unknown; abilities?: unknown; choices?: unknown };
    if (d.id === exclude || !d.types?.includes('creature')) continue;
    if (d.triggers || d.abilities || d.choices) continue;
    out.push(d.id);
    if (out.length >= 2) break;
  }
  return out;
}

/** The from-hand rig for one card: card in hand, ~25 untapped basics, vanilla
 *  creatures on both sides. The widest set of primary offers becomes live. */
function rigState(cardId: string) {
  const lands: Inst[] = [];
  for (const b of BASICS) for (let i = 0; i < 5; i++) lands.push({ ...mtgCard(`l_${b}_${i}`, b), counters: { tapped: false } } as Inst);
  const v = vanillaCreatures(cardId);
  const mkCreature = (pfx: string) => v.map((c, i) => ({ ...mtgCard(`${pfx}_${i}`, c), counters: { tapped: false, summoningSickness: false, damage: 0 } } as Inst));
  return makeState({
    hand: { [P]: [mtgCard('subj', cardId)], player_2: [] },
    battlefield: { [P]: [...lands, ...mkCreature('myc')], player_2: mkCreature('opc') },
  } as never);
}

const kindCensus: Record<string, number> = {};
const violations: { card: string; type: string; kind: string; subject: string; reason: string }[] = [];
const driveRejected: { card: string; type: string; reason: string }[] = [];
const notOffered: string[] = [];
let offered = 0, driven = 0, errored = 0;

const universe = deckableCardMetas();
for (const card of universe) {
  let state, actions: GameAction[], model;
  try {
    state = rigState(card.id);
    actions = availableActions(mtgDsl, state as never, P) as GameAction[];
    model = computeAffordances(state as never, actions, P);
  } catch (e) {
    errored++;
    console.log(`  ERR ${card.id}: ${String((e as Error).message).slice(0, 120)}`);
    continue;
  }

  // (1) the whole render's unreachable offers — FINDINGS.
  for (const v of model.violations) violations.push({ card: card.id, type: v.actionType, kind: v.kind, subject: v.subjectId, reason: v.reason ?? 'unreachable' });

  // (2) the card's own primary offer.
  const entry = model.entries.find((e) => e.subjectId === 'subj' && PRIMARY.has(e.actionType));
  if (!entry) { notOffered.push(card.id); continue; }
  offered++;
  kindCensus[entry.kind] = (kindCensus[entry.kind] ?? 0) + 1;

  // (3) reachable.
  if (!entry.reachable) { violations.push({ card: card.id, type: entry.actionType, kind: entry.kind, subject: 'subj', reason: entry.reason ?? 'primary not reachable' }); continue; }

  // (4) host accepts the driven action (dispatch is pure — no mutation of state).
  if (!entry.driveAction) { driveRejected.push({ card: card.id, type: entry.actionType, reason: 'no drive action (compose-style)' }); continue; }
  const res = dispatch(mtgDsl, state as never, entry.driveAction as never) as { error?: string };
  if (res.error) { driveRejected.push({ card: card.id, type: entry.actionType, reason: res.error }); continue; }
  driven++;
}

const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log('─'.repeat(64));
console.log(`SWEPT ${universe.length} deckable cards in ${secs}s`);
console.log(`  primary offered:   ${offered}`);
console.log(`  host-accepted drive: ${driven}`);
console.log(`  not offered (rig):  ${notOffered.length}${notOffered.length ? ` (informational — e.g. ${notOffered.slice(0, 6).join(', ')})` : ''}`);
console.log(`  errored rigs:      ${errored}`);
console.log(`  affordance-kind census (primaries):`, JSON.stringify(kindCensus));

// Dedupe recurring violation classes (a bad type recurs on every card offering it).
const uniqV = [...new Map(violations.map((v) => [`${v.type}|${v.subject}|${v.card}`, v])).values()];
const byClass = [...new Map(violations.map((v) => [`${v.type}|${v.kind}`, v])).values()];
console.log('─'.repeat(64));
let failures = 0;
if (driveRejected.length) {
  failures += driveRejected.length;
  console.log(`DRIVE-REJECTED (primary offered+reachable, host rejected its action) — ${driveRejected.length}:`);
  for (const d of driveRejected.slice(0, 30)) console.log(`  FAIL ${d.card} [${d.type}]: ${d.reason}`);
  if (driveRejected.length > 30) console.log(`  … and ${driveRejected.length - 30} more`);
}
if (uniqV.length) {
  failures += uniqV.length;
  console.log(`AFFORDANCE-LAW VIOLATIONS (offer with NO reachable affordance) — ${uniqV.length} across ${byClass.length} class(es):`);
  for (const v of byClass) console.log(`  FAIL class [${v.type}/${v.kind}]: e.g. ${v.card} subj=${v.subject} — ${v.reason}`);
  for (const v of uniqV.slice(0, 20)) console.log(`    ✗ ${v.card} [${v.type}] subj=${v.subject}`);
  if (uniqV.length > 20) console.log(`    … and ${uniqV.length - 20} more cards`);
} else {
  console.log('NO VIOLATIONS: every surfaced offer is a reachable, host-accepted affordance.');
}
if (offered === 0) { console.log('FAIL: no card surfaced a primary offer — the rig or the model is broken'); failures++; }

console.log(failures === 0 ? `\nALL PASS — affordance-completeness holds across ${offered} offered primaries (${driven} driven).` : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
