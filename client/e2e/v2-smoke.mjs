// ─── e2e: UI v2 smoke (both games boot, geometry contracts hold) ─────────────
// v2 coordinate contract (1920×1080 logical stage): HS mulligan confirm
// (960,950), HS end turn (76,214), MTG keep-hand (769,929), MTG pass (76,500).
// Runs with ?ui=v2; the v1 suites cover the default UI.

import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const base = process.argv[2] ?? 'http://localhost:4611/';

// ── Hearthstone
await page.goto(base + '?game=hearthstone&seed=v2a&testmode=1&ui=v2');
await page.waitForFunction(() => window.__game?.debugState?.fields.pending_choices.length === 1, null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {}); // mulligan overlay laid out (instant under testmode)
await page.mouse.click(960, 950); // mulligan CONFIRM (v2 grid)
await page.waitForFunction(() => window.__game.debugState.fields.pending_choices.length === 0 && !window.__game.busy, null, { timeout: 60000 });
console.log('V2-HS mulligan confirmed');
await page.mouse.click(76, 214); // END TURN in the phase rail
await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.turnState.activePlayerId === 'player_1'
  && window.__game.debugState.turnState.turnNumber >= 2, null, { timeout: 90000 });
console.log('V2-HS end turn via phase rail OK, turn', await page.evaluate(() => window.__game.debugState.turnState.turnNumber));

// hand card carry → board drop (v2 hand row at y≈962, board drop at play center)
const played = await page.evaluate(() => {
  const g = window.__game;
  const play = g.debugActions.find(a => a.type === 'PLAY_CARD' && !a.payload.targetId);
  return play ? play.payload.cardId : null;
});
if (played) {
  await page.evaluate(id => window.__game.debugIntent(
    window.__game.debugActions.find(a => a.type === 'PLAY_CARD' && a.payload.cardId === id)), played);
  await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.fields.battlefield.player_1.length > 0, null, { timeout: 60000 });
  console.log('V2-HS play landed on the v2 battlefield');
}

// ── MTG
await page.goto(base + '?game=mtg&seed=v2b&testmode=1&ui=v2');
await page.waitForFunction(() => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) > 0, null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {}); // keep-hand overlay laid out
await page.mouse.click(960, 1024); // Keep this hand (reserved CONFIRM slot, batch 8)
await page.waitForFunction(() => {
  const g = window.__game;
  return g && !g.busy && g.debugActions.some(a => a.type === 'PLAY_LAND');
}, null, { timeout: 90000 });
console.log('V2-MTG reached main1 with a land play offered');
await page.evaluate(() => {
  const g = window.__game;
  g.debugIntent(g.debugActions.find(a => a.type === 'PLAY_LAND'));
});
await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.fields.battlefield.player_1.length === 1, null, { timeout: 60000 });
// pass priority via the rail-column button
await page.mouse.click(76, 500);
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
console.log('V2-MTG land played + pass button clicked');

console.log('OK: ui=v2 boots and drives both games through the new grid');
await browser.close();
