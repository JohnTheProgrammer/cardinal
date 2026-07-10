// ─── e2e: UI fuzz (affordance-driven random play) ────────────────────────────
// The in-motion member of the Affordance-Completeness suite (see client/CLAUDE.md
// "Naming vocabulary").
// Plays seeded MTG games by choosing moves EXCLUSIVELY through the affordance
// hook — every step reads window.__affordances(), picks a reachable entry with a
// seeded RNG, and drives it through window.__drive (submit). This exercises the
// affordance-completeness law in MOTION (not the static per-card sweep): as the
// real game walks arbitrary states, it asserts continuously that
//   • no offer is ever un-affordanced   (model.violations stays empty),
//   • every affordance we drive is host-ACCEPTED (no rejected drive),
//   • the client never STALLS (busy always clears; a live must-act state always
//     has a drivable affordance), and
//   • NO REJECTION TOAST flashes (LAW #4, Issue C) — the client must never
//     submit an action the host rejects and then silently recover. See the law's
//     scoping note below: this is a LOCAL-play law only.
//
// LAW #4 SCOPE — LOCAL DRIVEN PLAY ONLY. This runs a same-process host (bot/
// hotseat), so the model the client probes against and the host that settles the
// action are one settled state at drive time: a rejection here can ONLY be a
// client bug (it composed a bad action then retried). In NETWORK play a host
// rejection is legitimate (two seats race) and the toast is CORRECT UX — the
// client must still toast real rejections everywhere. Do NOT extend this
// zero-toast assertion to the networked path.
// A violation prints the offending state and FAILS. Step-capped + duration-knobbed
// so the default run fits the browser tier budget; census printed at the end.
//
//   FUZZ_SEEDS=n   how many seeded games (default 2)
//   FUZZ_STEPS=n   max drives per game (default 70)
//   node e2e/ui-fuzz.mjs [baseUrl]

import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:4611/';
// Each browser step is ~10s of real UI (drive + bot pump + settle), so the tier
// default is a single short game; raise FUZZ_STEPS/FUZZ_SEEDS for an offline soak.
const SEEDS = Number(process.env.FUZZ_SEEDS ?? 1);
const STEPS = Number(process.env.FUZZ_STEPS ?? 12);
const t0 = Date.now();
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };

// deterministic LCG so a failing run is reproducible from its seed label.
function rng(seedStr) {
  let s = 0; for (const c of seedStr) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  s = (s || 1) >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
}

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('  pageerror:', e.message));

const census = { drives: 0, byKind: {}, games: 0, turnsReached: 0, gamesOver: 0 };
const violations = [];  // { seed, class, detail }

// wait until the seat must act (or the game ended); the controller auto-pumps the
// bot's turns, so this returns once control is genuinely ours again.
async function waitActable(timeout = 25000) {
  return page.waitForFunction(() => {
    const g = window.__game;
    if (!g || g.busy) return false;
    const m = window.__affordances();
    return m.gameOver || m.mustAct;
  }, null, { timeout, polling: 100 }).then(() => true).catch(() => false);
}

for (let gi = 0; gi < SEEDS; gi++) {
  const seed = `fuzz${gi}`;
  const rand = rng(seed);
  await page.goto(`${base}?game=mtg&seed=${seed}&testmode=1`);
  await page.waitForFunction(() => !!window.__game && !!window.__affordances, null, { timeout: 60000 });
  census.games++;
  let maxTurn = 0, ended = false;
  // LAW #4 baseline: rejection toasts recorded so far (the testmode toast hook
  // exposes window.__rejectionToasts / window.__toasts). Any INCREASE during a
  // driven step is a client-composed reject-then-recover flash — a violation.
  let seenRejects = await page.evaluate(() => window.__rejectionToasts ?? 0);

  for (let step = 0; step < STEPS; step++) {
    const live = await waitActable();
    const snap = await page.evaluate(() => {
      const g = window.__game; const m = window.__affordances(); const s = g.debugState;
      return {
        gameOver: m.gameOver, mustAct: m.mustAct, offersTotal: m.offersTotal,
        busy: g.busy,
        turn: s.turnState.turnNumber, phase: m.phase,
        violations: m.violations.map((v) => ({ type: v.actionType, kind: v.kind, subject: v.subjectId, reason: v.reason ?? '' })),
        // drivable reachable entries, in model order
        pick: m.entries.map((e, i) => ({ i, kind: e.kind, type: e.actionType, reachable: e.reachable, hasDrive: !!e.driveAction, label: e.label })),
      };
    });
    maxTurn = Math.max(maxTurn, snap.turn);

    // LAW #1 — no un-affordanced offer, ever.
    for (const v of snap.violations) {
      violations.push({ seed, class: 'no-affordance', detail: `[${v.type}/${v.kind}] subj=${v.subject} @${snap.phase} turn${snap.turn}: ${v.reason}` });
    }

    if (snap.gameOver) { ended = true; census.gamesOver++; break; }
    if (!live) { violations.push({ seed, class: 'stall', detail: `busy never cleared / no actable state @${snap.phase} turn${snap.turn} (offers=${snap.offersTotal})` }); break; }

    const drivable = snap.pick.filter((e) => e.reachable && e.hasDrive);
    if (drivable.length === 0) {
      // The actable window can EVAPORATE between waitActable's poll and this
      // snapshot: the controller's auto-pass may seize a momentary priority
      // window and re-enter the bot pump (observable since testmode wait()
      // yields macrotasks). A snapshot that's mid-pump or no-longer-must-act is
      // that race, not a stall — re-await. A REAL dead end persists: the next
      // iteration's settled sample (busy=false, mustAct=true, drivable empty)
      // still lands here and fails.
      if (snap.busy || !snap.mustAct) continue;
      // must-act but nothing drivable = a dead end (compose-only choice or an
      // unreachable-only offer set) — a stall FINDING.
      violations.push({ seed, class: 'stall', detail: `must-act with no drivable affordance @${snap.phase} turn${snap.turn}: offers=${JSON.stringify(snap.pick).slice(0, 200)}` });
      break;
    }

    const choice = drivable[Math.floor(rand() * drivable.length)];
    // Drive by IDENTITY, not raw index: the model can recompute between the
    // snapshot and this evaluate (the same evaporation race as above — auto-pass
    // consumes the window and the entry list shifts). Re-find the chosen entry;
    // if it no longer exists the world legitimately moved on — that is NOT a
    // host rejection, so re-await instead of miscounting it as a Law #2 hit.
    const res = await page.evaluate((want) => {
      const m = window.__affordances();
      const match = (x) => x && x.kind === want.kind && x.actionType === want.type
        && x.label === want.label && x.reachable && !!x.driveAction;
      const idx = match(m.entries[want.i]) ? want.i : m.entries.findIndex(match);
      if (idx < 0) return { stale: true };
      return window.__game.driveAffordance(idx, { submit: true });
    }, { i: choice.i, kind: choice.kind, type: choice.type, label: choice.label });
    if (res.stale) continue;
    census.drives++;
    census.byKind[choice.kind] = (census.byKind[choice.kind] ?? 0) + 1;

    // LAW #2 — a reachable affordance we drove must be host-accepted.
    if (!res.ok) {
      violations.push({ seed, class: 'rejected-drive', detail: `[${choice.type}/${choice.kind}] "${choice.label}" @${snap.phase} turn${snap.turn}: ${res.reason}` });
    }
    // LAW #4 — no rejection toast during LOCAL driven play (see scope note up
    // top). A drive we composed and the host accepted must leave no red banner;
    // an INCREASE means some client path submitted a rejected action behind our
    // back and recovered (the Issue-C class). Report the toast texts.
    const rej = await page.evaluate(() => ({ n: window.__rejectionToasts ?? 0, msgs: (window.__toasts ?? []).filter((t) => t.error).map((t) => t.message) }));
    if (rej.n > seenRejects) {
      violations.push({ seed, class: 'rejection-toast', detail: `@${snap.phase} turn${snap.turn} after [${choice.kind}] "${choice.label}": ${JSON.stringify(rej.msgs.slice(-(rej.n - seenRejects)))}` });
      seenRejects = rej.n;
    }
    // LAW #3 (the client must settle after a drive — no wedged animation queue) is
    // folded into the next loop's waitActable: if busy never clears it returns
    // false and we record a stall there. Cheap progress line every few steps (also
    // feeds the runner's silence watchdog — this script goes quiet while the bot
    // pumps its turns).
    if (step % 3 === 0) console.log(`  ${seed} step ${step}: turn ${snap.turn} ${snap.phase}, drove [${choice.kind}] "${choice.label}"`);
  }
  census.turnsReached = Math.max(census.turnsReached, maxTurn);
  console.log(`  ${seed}: ${ended ? 'game over' : 'step-capped'} at turn ${maxTurn} (${census.drives} total drives)`);
}

const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log('─'.repeat(64));
console.log(`FUZZ ${census.games} game(s), ${census.drives} affordance drives in ${secs}s`);
console.log(`  max turn reached: ${census.turnsReached}   games ended: ${census.gamesOver}/${census.games}`);
console.log(`  drive census by affordance kind:`, JSON.stringify(census.byKind));

await browser.close();
if (violations.length) {
  const byClass = violations.reduce((m, v) => ((m[v.class] = (m[v.class] ?? 0) + 1), m), {});
  console.log('─'.repeat(64));
  console.log(`VIOLATIONS — ${violations.length}:`, JSON.stringify(byClass));
  for (const v of violations.slice(0, 30)) console.log(`  ✗ [${v.class}] ${v.seed}: ${v.detail}`);
  fail(`${violations.length} affordance-law violation(s) during fuzz`);
}
if (census.drives === 0) fail('fuzz drove zero affordances — hook or boot is broken');
console.log(`\nOK: ${census.drives} affordance drives across ${census.games} seeded game(s), no law violations.`);
