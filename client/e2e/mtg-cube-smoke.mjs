// ─── e2e: cube smoke — a long offer-driven game must never wedge ────────────
// The Wave 11 contract ("client smoke against the sibling repo"): boot the
// builtin decks, drive P1 purely from availableActions (lands → casts →
// choices via enumerated offers → pass), let the bot drive P2, and require
// visible progress every window. A wedge (frozen choice with no offers, a
// stuck phase, a pageerror) fails with a state dump.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
let pageErr = null;
page.on('pageerror', e => { pageErr = String(e).slice(0, 300); });

const TURN_LIMIT = 14;
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&seed=cube-smoke-1&testmode=1');
await page.waitForFunction(() => !!window.__game?.debugState, null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

let lastProgress = 0; // iteration of the last observed state change
let lastSig = '';
let lastTurn = 0;
let lastBeat = Date.now();
for (let i = 0; i < 900; i++) {
  if (pageErr) fail(`pageerror: ${pageErr}`);
  const st = await page.evaluate(() => {
    const g = window.__game;
    const s = g.debugState;
    return {
      over: g.debugState.counters.game_over === true,
      turn: s.turnState.turnNumber,
      phase: s.turnState.phaseId,
      sig: `${s.turnState.turnNumber}|${s.turnState.phaseId}|${s.fields.stack.length}|${s.fields.pending_choices.length}|${JSON.stringify(s.counters.health)}|${(s.fields.hand.player_1 || []).length}`,
      busy: g.busy,
    };
  });
  // Liveness: a per-turn line + a periodic heartbeat so the shared runner's
  // silence watchdog can tell "making progress but slow under contention" from
  // "genuinely wedged" — a silent full-game loop is the one thing the tier must
  // never do (it false-trips the 180s watchdog under CPU load).
  if (st.turn !== lastTurn) { lastTurn = st.turn; lastBeat = Date.now(); console.log(`turn ${st.turn} (${st.phase})`); }
  else if (Date.now() - lastBeat > 15000) { lastBeat = Date.now(); console.log(`… still on turn ${st.turn} ${st.phase} (i=${i})`); }
  if (st.over || st.turn >= TURN_LIMIT) break;
  if (st.sig !== lastSig) { lastSig = st.sig; lastProgress = i; }
  if (i - lastProgress > 80) {
    const dump = await page.evaluate(() => ({
      phase: window.__game.debugState.turnState.phaseId,
      pending: window.__game.debugState.fields.pending_choices.map(c => c.entityId),
      offers: window.__game.debugActions.map(a => a.type).slice(0, 20),
    }));
    fail(`no progress for 80 iterations: ${JSON.stringify(dump)}`);
  }
  if (st.busy) { await page.waitForTimeout(60); continue; }
  await page.evaluate(() => {
    const g = window.__game;
    const acts = g.debugActions;
    const choice = g.debugState.fields.pending_choices[0];
    if (choice) {
      // enumerated offers first; compose-family templates fall back to the
      // Totality-Law identity answers the soup provides
      const offers = acts.filter(a => a.type === 'SUBMIT_CHOICE');
      // prefer a keep/decline-shaped answer over aggressive arms (mulligan
      // loops forever if you always take the first offer)
      const offer = offers.find(a => a.payload.answer?.keep === true)
        ?? offers.find(a => a.payload.answer?.cardId !== undefined)
        ?? offers[0];
      if (offer) { g.debugIntent(offer); return; }
      return; // choice with no offers yet — progress watchdog catches real wedges
    }
    const land = acts.find(a => a.type === 'PLAY_LAND');
    if (land) { g.debugIntent(land); return; }
    // prefer an untargeted cast (safe), else any cast, else pass
    const cast = acts.find(a => a.type === 'CAST_SPELL' && (a.payload.targets ?? []).length === 0)
      ?? acts.find(a => a.type === 'CAST_SPELL');
    if (cast && g.debugState.turnState.activePlayerId === 'player_1') { g.debugIntent(cast); return; }
    const pass = acts.find(a => a.type === 'EXCHANGE_PRIORITY');
    if (pass) { g.debugIntent(pass); return; }
  });
  await page.waitForTimeout(60);
}

const end = await page.evaluate(() => ({
  turn: window.__game.debugState.turnState.turnNumber,
  over: window.__game.debugState.counters.game_over,
  health: window.__game.debugState.counters.health,
  bf1: (window.__game.debugState.fields.battlefield.player_1 || []).length,
  bf2: (window.__game.debugState.fields.battlefield.player_2 || []).length,
}));
console.log('end state:', JSON.stringify(end));
if (pageErr) fail(`pageerror: ${pageErr}`);
if (!end.over && end.turn < TURN_LIMIT) fail(`stalled at turn ${end.turn}`);
await page.screenshot({ path: process.env.SCRATCH + '/cube-smoke-end.png' });
console.log(`PASS (${end.over ? 'game over' : `reached turn ${end.turn}`})`);
await browser.close();
process.exit(0);
