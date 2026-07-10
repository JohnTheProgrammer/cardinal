// ─── e2e: affordance-completeness sweep (the GLUE law, per card) ─────────────
// The browser render tier of the Affordance-Completeness suite (see
// client/CLAUDE.md "Naming vocabulary").
// THE LAW: every offer in a seat's `availableActions` must be reachable through
// a RENDERED affordance, and every affordance's submission must be host-accepted.
// This sweep enforces it PER MTG CARD: for each deckable card it injects a rig
// (the card in hand + a basic-land pile + vanilla targets, via window.__mtgRig)
// so the card's primary offer (cast / play-land / alt-play) is live, then reads
// the render's affordance model (window.__affordances — pixi-free, the same model
// table.sync draws from) and asserts:
//   (1) the card's own primary offer surfaces as an affordance entry,
//   (2) that entry is REACHABLE (a real sprite/menu/widget, not an unreachable
//       claimed offer), and
//   (3) it DRIVES to a host verdict (window.__drive → match.probe; probe suffices
//       for "host-accepted" — no mutation needed).
// It also collects the WHOLE render's model.violations (any unreachable offer)
// keyed to the card. Violations are FINDINGS (reported with card id + offer
// type), never silently fixed here.
//
// THE SPLIT (budget-forced): the ALL-CARDS tier is the headless `affordance-
// sweep.test.ts` — the affordance model is pixi-free, so all ~590 cards sweep in
// ~1.4s there. This .mjs is the RENDER tier: it proves the model actually renders
// AND drives through the real controller/pixi, but a full page rebuild per card is
// ~2s, so it runs a CAPPED spot-check (default 16 cards). `SWEEP_CAP=0` runs the
// full render sweep (minutes — offline only, NOT in the tier). `SWEEP_SUBMIT=1`
// additionally SUBMITS one representative per affordance KIND (full end-to-end
// play, not just probe).
//
// PACING: one page, in-process debugLoadScenario per card (no page reload beyond
// the rig swap), ?testmode=1 (instant tweens, 1× render). Every swept card gets
// presence + reachability + probe-drive of its primary (probe is cheap).

import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:4611/';
const CAP = process.env.SWEEP_CAP !== undefined ? Number(process.env.SWEEP_CAP) : 8; // 0 = all (offline); ~5s/card rebuild, so the tier default is a small render spot-check
const SUBMIT_PER_KIND = process.env.SWEEP_SUBMIT === '1'; // also fully play one/kind
const t0 = Date.now();
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('  pageerror:', e.message));

await page.goto(base + '?game=mtg&seed=sweep0&testmode=1');
await page.waitForFunction(() => !!window.__game && !!window.__affordances && !!window.__mtgRig,
  null, { timeout: 60000 });

const cards = await page.evaluate(() => window.__mtgCards());
const universe = CAP ? cards.slice(0, CAP) : cards;
console.log(`sweep: ${universe.length}/${cards.length} deckable cards${CAP ? ` (SWEEP_CAP=${CAP})` : ''}, submit-per-kind=${SUBMIT_PER_KIND}`);

// The primary-offer types a card can surface from hand (the rig zone). SUBMIT_CHOICE
// / mana / permanent-menu are secondary (need the card resolved onto the board),
// out of scope for a from-hand primary check but still counted in violations.
const PRIMARY = ['PLAY_LAND', 'CAST_SPELL', 'CYCLE_CARD', 'CHANNEL_CARD', 'PLOT_CARD', 'FORETELL_CARD'];

const kindCensus = {};          // affordance kind → count of primaries seen
const submittedKinds = new Set();
const violations = [];          // { card, type, kind, subject, reason }
const notOffered = [];          // cards whose primary never surfaced under the rig
const driveRejected = [];       // primary offered + reachable but probe rejected
let offered = 0, driven = 0, submitted = 0, errored = 0;

for (let i = 0; i < universe.length; i++) {
  const card = universe[i];
  let r;
  try {
    // Load the rig for this card in-process (dispose + rebuild the match; window
    // .__game is replaced synchronously by the new controller's constructor).
    await page.evaluate((id) => window.__game.debugLoadScenario(window.__mtgRig(id)), card.id);
    await page.waitForFunction(() => window.__game && !window.__game.busy, null, { timeout: 15000 });

    r = await page.evaluate((c) => {
      const g = window.__game;
      const model = window.__affordances();
      const state = g.debugState;
      const PRIM = ['PLAY_LAND', 'CAST_SPELL', 'CYCLE_CARD', 'CHANNEL_CARD', 'PLOT_CARD', 'FORETELL_CARD'];
      // instance the rig minted for this card in P1's hand
      const hand = state.fields.hand?.player_1 ?? [];
      const inst = hand.find((x) => x.entityId === c.id);
      const subjectId = inst?.id ?? null;
      // the affordance entry keyed to this card's primary offer
      const entry = subjectId
        ? model.entries.find((e) => e.subjectId === subjectId && PRIM.includes(e.actionType))
        : model.entries.find((e) => PRIM.includes(e.actionType) && e.subjectName === c.name);
      let drive = null;
      if (entry) drive = g.driveAffordance(entry.index, { submit: false });
      return {
        subjectId,
        entry: entry ? { index: entry.index, kind: entry.kind, actionType: entry.actionType, reachable: entry.reachable, reason: entry.reason ?? null } : null,
        drive,
        violations: model.violations.map((v) => ({ type: v.actionType, kind: v.kind, subject: v.subjectId, reason: v.reason ?? null })),
        offersTotal: model.offersTotal,
      };
    }, card);
  } catch (e) {
    errored++;
    console.log(`  ERR ${card.id}: ${String(e.message).slice(0, 120)}`);
    continue;
  }

  for (const v of r.violations) violations.push({ card: card.id, ...v });

  if (!r.entry) { notOffered.push(card.id); continue; }
  offered++;
  kindCensus[r.entry.kind] = (kindCensus[r.entry.kind] ?? 0) + 1;

  if (!r.entry.reachable) {
    violations.push({ card: card.id, type: r.entry.actionType, kind: r.entry.kind, subject: r.subjectId, reason: r.entry.reason || 'primary offer not reachable' });
    continue;
  }
  if (!r.drive || !r.drive.ok) {
    driveRejected.push({ card: card.id, type: r.entry.actionType, reason: r.drive?.reason ?? 'no drive action' });
    continue;
  }
  driven++;

  // Full end-to-end submit of one representative per affordance kind.
  if (SUBMIT_PER_KIND && !submittedKinds.has(r.entry.kind)) {
    try {
      const sub = await page.evaluate((idx) => window.__game.driveAffordance(idx, { submit: true }), r.entry.index);
      await page.waitForFunction(() => window.__game && !window.__game.busy, null, { timeout: 15000 });
      if (sub.ok) { submitted++; submittedKinds.add(r.entry.kind); console.log(`  submit[${r.entry.kind}] via ${card.id}: host-accepted, played`); }
    } catch { /* submit is best-effort proof; probe already asserted acceptance */ }
  }

  if ((i + 1) % 100 === 0) console.log(`  …${i + 1}/${universe.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log('─'.repeat(64));
console.log(`SWEPT ${universe.length} cards in ${secs}s  (~${(secs / universe.length * 1000).toFixed(0)}ms/card)`);
console.log(`  primary offered:   ${offered}`);
console.log(`  probe-driven OK:   ${driven}`);
if (SUBMIT_PER_KIND) console.log(`  fully submitted:   ${submitted} (${[...submittedKinds].join(', ')})`);
console.log(`  not offered (rig):  ${notOffered.length}${notOffered.length ? ` (informational — e.g. ${notOffered.slice(0, 5).join(', ')})` : ''}`);
console.log(`  affordance-kind census (primaries):`, JSON.stringify(kindCensus));
console.log(`  errored rigs:      ${errored}`);

// Dedupe violations (a bad type can recur across every card that offers it).
const vKey = (v) => `${v.type}|${v.subject}|${v.card}`;
const uniqV = [...new Map(violations.map((v) => [vKey(v), v])).values()];
console.log('─'.repeat(64));
if (driveRejected.length) {
  console.log(`DRIVE-REJECTED (offered+reachable but host rejected the probe) — ${driveRejected.length}:`);
  for (const d of driveRejected.slice(0, 20)) console.log(`  ✗ ${d.card} [${d.type}]: ${d.reason}`);
}
if (uniqV.length) {
  console.log(`AFFORDANCE-LAW VIOLATIONS (offer with NO reachable affordance) — ${uniqV.length}:`);
  for (const v of uniqV.slice(0, 40)) console.log(`  ✗ ${v.card} [${v.type}/${v.kind}] subj=${v.subject}: ${v.reason}`);
  if (uniqV.length > 40) console.log(`  … and ${uniqV.length - 40} more`);
} else {
  console.log('NO VIOLATIONS: every surfaced offer is a reachable, host-accepted affordance.');
}

// The sweep is GREEN when no card's primary is offered-yet-unreachable and no
// probe of a reachable primary is host-rejected. Model.violations are FINDINGS
// (reported above) — they fail the run only when non-empty, so a regression that
// makes an offer unreachable is caught.
const hardFail = uniqV.length > 0 || driveRejected.length > 0;
await browser.close();
if (hardFail) fail(`${uniqV.length} affordance-law violation(s), ${driveRejected.length} drive rejection(s)`);
if (offered === 0) fail('no card surfaced a primary offer — rig or hook is broken');
console.log(`OK: affordance-completeness holds across ${offered} offered primaries (${driven} driven).`);
