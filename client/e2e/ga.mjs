// ─── e2e: GA adapter — offers live, activation resolves through the stack ────
// BOT MODE (default): P2 is the offer-driven greedy bot. Boots ?game=ga,
// asserts the enumerate-driven offer list is parity-clean, activates a card
// onto the Effects Stack, passes as P1 (the bot answers host-side), and
// checks the card resolved somewhere real.

import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const base = process.argv[2] ?? 'http://localhost:4611/';

await page.goto(base + '?game=ga&seed=ga-e2e-1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.fields && !window.__game.busy && window.__game.debugActions.length > 0, null, { timeout: 60000 });

const g0 = await page.evaluate(() => {
  const g = window.__game;
  const types = {};
  for (const a of g.debugActions) types[a.type] = (types[a.type] ?? 0) + 1;
  // parity: every offer probes clean
  const dirty = g.debugActions.filter(a => g.debugTry(a) !== null).length;
  return { phase: g.debugState.turnState.phaseId, types, dirty };
});
console.log('G0 (offers):', JSON.stringify(g0));
if (g0.dirty !== 0) fail(`${g0.dirty} offers failed probe (parity)`);
if (!g0.types.EXCHANGE_PRIORITY) fail('no pass offer');

// G1: activate the first offered card → it lands on the Effects Stack.
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 60000 });
const activated = await page.evaluate(() => {
  const g = window.__game;
  const offer = g.debugActions.find(a => a.type === 'ACTIVATE');
  if (!offer) return null;
  g.debugIntent(offer);
  return offer.payload.cardId;
});
if (activated) {
  await page.waitForFunction(() => window.__game.debugState.fields.stack.length === 1, null, { timeout: 30000 });
  console.log('G1: card on the Effects Stack');

  // G2: pass as P1; the bot passes host-side; the stack resolves LIFO.
  for (let i = 0; i < 10; i++) {
    await page.waitForFunction(() => !window.__game.busy, null, { timeout: 30000 });
    const stackLen = await page.evaluate(() => window.__game.debugState.fields.stack.length);
    if (stackLen === 0) break;
    await page.evaluate(() => {
      const pass = window.__game.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
      if (pass) window.__game.debugIntent(pass);
    });
    await page.waitForTimeout(100); // let the pass dispatch before the next !busy poll
  }
  await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.fields.stack.length === 0, null, { timeout: 30000 });
  const after = await page.evaluate(() => {
    const s = window.__game.debugState;
    return {
      field: (s.fields.field.player_1 || []).length,
      intent: (s.fields.intent.player_1 || []).length,
      gy: (s.fields.graveyard.player_1 || []).length,
    };
  });
  console.log('G2 (resolved):', JSON.stringify(after));
  if (after.field + after.intent + after.gy < 2) fail('activated card did not resolve anywhere (champion counts as 1 field)');
} else {
  console.log('G1/G2 skipped: no ACTIVATE offer at boot (seed dealt none)');
}

// G3: pass through my remaining phases — the BOT takes its whole turn
// host-side and the turn comes back to me.
const t0 = await page.evaluate(() => window.__game.debugState.turnState.turnNumber);
for (let i = 0; i < 40; i++) {
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 60000 });
  const s = await page.evaluate(() => ({
    turn: window.__game.debugState.turnState.turnNumber,
    active: window.__game.debugState.turnState.activePlayerId,
    over: window.__game.debugState.counters.game_over,
  }));
  if (s.over) break;
  if (s.turn >= t0 + 2 && s.active === 'player_1') break; // my NEXT turn — bot's whole turn ran
  await page.evaluate(() => {
    // the bot's attacks can post ME a choice (intercept/retaliation) — answer
    // with the first enumerated option (the decline arm), like the UI buttons
    const g = window.__game;
    const act = g.debugActions.find(a => a.type === 'SUBMIT_CHOICE')
      ?? g.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
    if (act) g.debugIntent(act);
  });
  await page.waitForTimeout(100);
}
const g3 = await page.evaluate(() => ({
  turn: window.__game.debugState.turnState.turnNumber,
  active: window.__game.debugState.turnState.activePlayerId,
  botField: (window.__game.debugState.fields.field.player_2 || []).length,
}));
console.log('G3 (bot turn ran):', JSON.stringify(g3));
if (g3.turn < 2) fail('the bot never took its turn');

// G4: UI CLICK — the materialize row. Pass/answer to MY materialize phase,
// click the offered material-deck card at the row position (940,520).
let matReady = false;
for (let i = 0; i < 50; i++) {
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 60000 });
  const s = await page.evaluate(() => ({
    phase: window.__game.debugState.turnState.phaseId,
    active: window.__game.debugState.turnState.activePlayerId,
    mats: window.__game.debugActions.filter(a => a.type === 'MATERIALIZE').length,
    over: window.__game.debugState.counters.game_over,
  }));
  if (s.over) break;
  if (s.phase === 'materialize' && s.active === 'player_1' && s.mats > 0) { matReady = true; break; }
  await page.evaluate(() => {
    const g = window.__game;
    const act = g.debugActions.find(a => a.type === 'SUBMIT_CHOICE')
      ?? g.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
    if (act) g.debugIntent(act);
  });
  await page.waitForTimeout(100);
}
if (matReady) {
  // row is centered on 940 with 116px pitch — compute the FIRST card's slot
  const firstX = await page.evaluate(() => {
    const n = window.__game.debugActions.filter(a => a.type === 'MATERIALIZE').length;
    return 940 + (0 - (n - 1) / 2) * 116;
  });
  await page.mouse.click(firstX, 520);
  await page.waitForFunction(() => window.__game.debugState.counters.materialized_this_turn.player_1 === true, null, { timeout: 30000 })
    .then(() => console.log('G4: materialize row UI-click landed'))
    .catch(() => fail('materialize UI click did not register'));
} else {
  console.log('G4 skipped: no materialize window reached (game ended early)');
}

console.log('OK: GA offers live and parity-clean; activation resolved; bot plays its turn');
await browser.close();
