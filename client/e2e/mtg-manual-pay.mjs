// ─── e2e: manual mana payment (batch 6 C — smart cast OFF) ───────────────────
// The held cast must: (1) NOT auto-tap (engine poolsOnly rejects pre-float),
// (2) survive its own mana taps (the mode-exit bug), (3) commit off the float
// with ONLY the user-chosen source tapped, (4) read as a MODE (staged card
// raised + orange, hand glow off while engaged).
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };

await page.addInitScript(() => {
  localStorage.setItem('cgc-mtg-smartcast', '0'); // the new dial: manual pay, smart priority stays ON
  localStorage.setItem('cgc-scenario-manualpay', JSON.stringify({
    fields: {
      hand: { player_1: ['burst_lightning'] },
      battlefield: {
        player_1: ['mountain', 'mountain', 'mountain'].map((m, i) => ({ id: `mt${i}`, entityId: m, counters: { tapped: false } })),
        player_2: [{ id: 'claw', entityId: 'hired_claw', counters: { tapped: false, summoningSickness: false, damage: 0 } }],
      },
    },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&scenario=manualpay&seed=mp1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

// enter targeting through the internal drop path (the carry gesture has its
// own coverage), stage the claw, commit via the rail CONFIRM
await page.evaluate(() => {
  const t = window.__game.table;
  t.activateHandCard(window.__game.debugState.fields.hand.player_1[0], 940, 600);
});
await page.waitForTimeout(250);
const clawPos = await page.evaluate(() => { const p = window.__game.table.permSprites.get('claw'); return { x: p.x, y: p.y }; });
await page.mouse.click(clawPos.x, clawPos.y);
await page.waitForTimeout(200);
await page.mouse.click(76, 500); // rail CONFIRM → manualCast intercepts into payMana
await page.waitForTimeout(300);

const held = await page.evaluate(() => ({
  mode: window.__game.table.mode?.kind,
  stack: window.__game.debugState.fields.stack.length,
  // the engine itself must refuse a pools-only cast before any float
  poolsOnly: window.__game.debugTry({
    type: 'CAST_SPELL', playerId: 'player_1',
    payload: { cardId: window.__game.debugState.fields.hand.player_1[0].id, targets: ['claw'], poolsOnly: true },
  }),
  stagedZ: window.__game.table.handSprites[0]?.zIndex,
}));
if (held.mode !== 'payMana') fail(`expected payMana mode, got ${held.mode}`);
if (held.stack !== 0) fail('cast must be HELD (stack 0) until CAST');
if (!String(held.poolsOnly ?? '').includes('floating mana alone')) fail(`engine must reject pools-only pre-float, got: ${held.poolsOnly}`);
if (held.stagedZ !== 500) fail('held cast must read as STAGED (raised, z500)');
console.log('OK-1: cast held, engine refuses auto-tap, mode is visible');

// tap a mountain: floats R and the mode SURVIVES its own payment
const mtPos = await page.evaluate(() => { const p = window.__game.table.permSprites.get('mt0'); return { x: p.x, y: p.y }; });
await page.mouse.click(mtPos.x, mtPos.y);
await page.waitForTimeout(500);
const floated = await page.evaluate(() => ({
  mode: window.__game.table.mode?.kind,
  floating: window.__game.debugState.counters.floating_mana.player_1,
}));
if (floated.mode !== 'payMana') fail(`mode must survive its own mana tap, got ${floated.mode} (the batch-6 mode-exit bug)`);
if (floated.floating !== 'R') fail(`expected R floated, got '${floated.floating}'`);
console.log('OK-2: mana tap floats R and the mode survives');

// CAST commits off the float — exactly the ONE user-chosen land tapped
await page.mouse.click(76, 500);
await page.waitForTimeout(400);
const done = await page.evaluate(() => ({
  stack: window.__game.debugState.fields.stack.length,
  clawGone: (window.__game.debugState.fields.battlefield.player_2[0]?.counters?.damage ?? 0) !== 0
    || window.__game.debugState.fields.battlefield.player_2.length === 0,
  tapped: window.__game.debugState.fields.battlefield.player_1.filter(p => p.counters?.tapped).length,
  mode: window.__game.table.mode?.kind,
}));
// stack===1 is TRANSIENT since batch 8 J: the committed-then-resolved outcome
// (claw damaged/dead) is equal evidence.
if (done.stack < 1 && !done.clawGone) fail(`cast never committed (stack ${done.stack}, claw intact)`);
if (done.tapped !== 1) fail(`exactly ONE land may be tapped (the user's), got ${done.tapped}`);
if (done.mode !== 'none') fail('mode must clear after CAST');
console.log('OK-3: CAST commits off the float, no auto-tapped extras');
console.log('PASS');
await browser.close();
process.exit(0);
