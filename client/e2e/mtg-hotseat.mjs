// Hotseat regression: both seats human, perspective follows the acting seat.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', e => console.log('PAGEERROR:', e.message));
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&seed=mtg-hot-1&testmode=1&hotseat=1');
// await the P1 mulligan overlay (pending choice up) rather than a fixed sleep.
// The London mulligan posts BOTH seats' choices into the view (length 2 at boot).
await page.waitForFunction(() => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) > 0, undefined, { timeout: 30000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
const v0 = await page.evaluate(() => window.__game.debugState.viewerId);
await page.mouse.click(960 - 190, 930); // P1 keeps
// perspective flips to the P2 seat for its mulligan (the regression under test)
await page.waitForFunction(() => window.__game.debugState.viewerId === 'player_2' && !window.__game.busy, undefined, { timeout: 30000 }).catch(() => {});
const v1 = await page.evaluate(() => window.__game.debugState.viewerId);
await page.mouse.click(960 - 190, 930); // P2 keeps
// both mulligans resolved → the game leaves setup
await page.waitForFunction(() => window.__game.debugState.fields.pending_choices.length === 0
  && window.__game.debugState.turnState.phaseId !== 'setup' && !window.__game.busy, undefined, { timeout: 30000 }).catch(() => {});
const s = await page.evaluate(() => {
  const st = window.__game.debugState;
  return { viewer: st.viewerId, pending: st.fields.pending_choices.length, phase: st.turnState.phaseId };
});
console.log(JSON.stringify({ v0, v1, after: s }));
const ok = v0 === 'player_1' && v1 === 'player_2' && s.pending === 0 && s.phase !== 'setup';
console.log(ok ? 'OK: hotseat perspective flips and both mulligans resolve' : 'FAIL');
await browser.close();
process.exit(ok ? 0 : 1);
