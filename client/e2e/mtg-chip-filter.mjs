// ─── e2e: counter-chip filter (review fix) ──────────────────────────────────
// A permanent carrying a genuine game counter (charge) AND an internal
// bookkeeping counter (enteredOnTurn, a Wave-10-style turn-stamp) must show a
// chip for the former and NOT leak the latter onto the card face.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-chip', JSON.stringify({
    fields: {
      battlefield: { player_1: [{
        id: 'aetherhub', entityId: 'spectral_sailor',
        counters: { tapped: false, charge: 3, enteredOnTurn: 4, activations_pump: 2 },
      }] },
    },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&scenario=chip&seed=ch1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
// sync-await: the perm sprite is laid out once the client is idle (instant
// under testmode) — replaces a fixed post-boot settle sleep.
await page.waitForFunction(() => !window.__game.busy && window.__game.table.permSprites.get('aetherhub'), null, { timeout: 10000 });

const chips = await page.evaluate(() =>
  window.__game.table.permSprites.get('aetherhub')?.chips?.text ?? '');
console.log('chips:', JSON.stringify(chips));
if (!/charge 3/.test(chips)) fail(`genuine counter 'charge 3' should render, got '${chips}'`);
if (/enteredOnTurn|entered/.test(chips)) fail(`internal turn-stamp leaked onto the face: '${chips}'`);
if (/activations/.test(chips)) fail(`activation latch leaked onto the face: '${chips}'`);
await page.screenshot({ path: process.env.SCRATCH + '/chip-filter.png' });
console.log('PASS');
await browser.close();
process.exit(0);
