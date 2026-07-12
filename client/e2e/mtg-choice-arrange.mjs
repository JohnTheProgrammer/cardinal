// ─── e2e: MTG orderedPick family renderer (choiceFamilies.ts) ────────────────
// Cast Ponder → the arrange choice renders the revealed top 3 as click-in-order
// cards. Click swamp, bolt, island → {order: [sw, lb, isl]} → ponder draws the
// new top (swamp) and lightning_bolt sits on top of the library.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-arrange', JSON.stringify({
    fields: {
      hand: { player_1: ['ponder'] },
      battlefield: { player_1: [{ id: 'is0', entityId: 'island', counters: { tapped: false } }] },
      deck: { player_1: ['lightning_bolt', 'island', 'swamp', 'brainstorm'] },
    },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&scenario=arrange&seed=a1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

// cast Ponder via the debug surface, then pass so it resolves
await page.evaluate(() => {
  const cast = window.__game.debugActions.find(a => a.type === 'CAST_SPELL');
  if (cast) window.__game.debugIntent(cast);
});
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
await page.evaluate(() => {
  const pass = window.__game.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
  if (pass) window.__game.debugIntent(pass);
});
await page.waitForFunction(
  () => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) > 0,
  null, { timeout: 20000 },
).catch(() => fail('arrange choice never posted'));
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {}); // overlay laid out once idle
await page.screenshot({ path: process.env.SCRATCH + '/arrange-before.png' });

// pool = deck top 3 in deck order: lightning_bolt(790), island(960), swamp(1130)
// at y = 480; click swamp, bolt, island → order [swamp, lightning_bolt, island]
await page.mouse.click(1130, 480);
await page.mouse.click(790, 480);
await page.mouse.click(960, 480);
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
await page.screenshot({ path: process.env.SCRATCH + '/arrange-picked.png' });
// ponder has a Shuffle alternative → CONFIRM sits left of center
await page.mouse.click(960, 1024); // orderedPick CONFIRM at the reserved slot (batch 8)
await page.waitForFunction(
  () => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) === 0,
  null, { timeout: 10000 },
).catch(() => fail('arrange did not resolve'));
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

const after = await page.evaluate(() => ({
  hand: window.__game.debugState.fields.hand.player_1.map(c => c.entityId),
  deckTop: window.__game.debugTruth().fields.deck.player_1.map(c => c.entityId).slice(0, 2),
}));
console.log('after:', JSON.stringify(after));
if (!after.hand.includes('swamp')) fail('ponder should have drawn the swamp placed on top');
if (after.deckTop[0] !== 'lightning_bolt') fail(`deck top should be lightning_bolt, got ${after.deckTop[0]}`);
console.log('PASS');
await browser.close();
process.exit(0);
