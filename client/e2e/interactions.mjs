// ─── e2e: canonical click-stage-confirm interaction (docs/interactions.md) ──
// Targeted battlecry: click card → carry → click board (activation, position
// captured) → click target (STAGE, no commit) → CONFIRM (the only commit).
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-stage-lab', JSON.stringify({
    fields: {
      hand: { player_1: ['ironforge_rifleman'] },
      battlefield: { player_2: [{ id: 'croc', entityId: 'river_crocolisk', counters: { damageTaken: 0, summoningSickness: false, attacksThisTurn: 0 } }] },
    },
    counters: { mana: { player_1: 10 }, max_mana: { player_1: 10 } },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=hearthstone&scenario=stage-lab&seed=st1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.fields && !window.__game.busy, null, { timeout: 60000 });

// 1. click the card in hand → it should be CARRIED (following cursor)
const info = await page.evaluate(() => {
  const hand = window.__game.debugState.fields.hand.player_1;
  return { n: hand.length, i: hand.findIndex(c => c.entityId === 'ironforge_rifleman') };
});
const spacing = Math.min(118, info.n > 1 ? 900 / (info.n - 1) : 0);
const x = 940 + (info.i - (info.n - 1) / 2) * spacing;
await page.mouse.move(x, 960, { steps: 5 });
await page.waitForTimeout(150);
await page.mouse.click(x, 960);
await page.waitForTimeout(100);

// 2. click the board → ACTIVATION (placement); battlecry targets → staging opens
await page.mouse.move(900, 636, { steps: 8 });
await page.mouse.click(900, 636);
await page.waitForTimeout(150);
await page.screenshot({ path: process.env.SCRATCH + '/stage-open.png' });

// 3. nothing committed yet — the board must still be empty, hand still holds it
const mid = await page.evaluate(() => {
  const s = window.__game.debugState;
  return { myBoard: (s.fields.battlefield.player_1 || []).length, hasRifle: s.fields.hand.player_1.some(c => c.entityId === 'ironforge_rifleman') };
});
if (mid.myBoard !== 0 || !mid.hasRifle) fail(`activation click committed early: ${JSON.stringify(mid)}`);

// 4. click the croc → STAGED (still no commit)
await page.mouse.click(940, 216);
await page.waitForTimeout(150);
await page.screenshot({ path: process.env.SCRATCH + '/stage-staged.png' });
const staged = await page.evaluate(() => (window.__game.debugState.fields.battlefield.player_1 || []).length);
if (staged !== 0) fail('staging click committed early');

// 5. CONFIRM → the whole intent commits: minion on board, croc took 1
await page.mouse.click(76, 280); // rail CONFIRM (under END TURN)
await page.waitForFunction(() => !window.__game.busy && (window.__game.debugState.fields.battlefield.player_1 || []).length === 1, null, { timeout: 30000 });
const post = await page.evaluate(() => {
  const s = window.__game.debugState;
  return { mine: s.fields.battlefield.player_1.map(c => c.entityId), crocDmg: s.fields.battlefield.player_2[0]?.counters?.damageTaken };
});
console.log('POST:', JSON.stringify(post));
if (post.crocDmg !== 1) fail('battlecry did not hit the staged target');
console.log('OK: click-place → stage → confirm played Rifleman at the chosen target');
await browser.close();
