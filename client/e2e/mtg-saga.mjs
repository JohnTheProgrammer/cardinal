// ─── e2e: saga rendering — lore chips + transform at the final chapter ──────
// Fable of the Mirror-Breaker on the battlefield: chapters tick at each of my
// Main 1s (lore chip Ch.I/II/III), chapter II's rummage choice is answered via
// enumerated offers, chapter III exiles it and returns Reflection of
// Kiki-Jiki (a new face with live P/T through the layer fold).
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-saga', JSON.stringify({
    fields: {
      // staged permanents skip trigger registration (debugTools) — the saga
      // must ENTER through a real cast for its chapter trigger to exist
      hand: { player_1: ['fable_of_the_mirror_breaker'] },
      battlefield: { player_1: ['m0', 'm1', 'm2'].map(id => ({ id, entityId: 'mountain', counters: { tapped: false } })) },
    },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&scenario=saga&seed=s1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

// cast the saga (2R) — entry registers sagaTriggers and sets lore
await page.evaluate(() => {
  const g = window.__game;
  const cast = g.debugActions.find(a => a.type === 'CAST_SPELL');
  if (cast) g.debugIntent(cast);
});
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

// drive turns: answer my pending choices via enumerated offers, else pass
const drive = async (until, label) => {
  for (let i = 0; i < 120; i++) {
    const done = await page.evaluate(until);
    if (done) return;
    await page.evaluate(() => {
      const g = window.__game;
      if (g.busy) return;
      const choice = g.debugState.fields.pending_choices[0];
      if (choice) {
        const offer = g.debugActions.find(a => a.type === 'SUBMIT_CHOICE');
        if (offer) g.debugIntent(offer);
        return;
      }
      const pass = g.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
      if (pass) g.debugIntent(pass);
    });
    await page.waitForTimeout(100);
  }
  fail(`timeout waiting for: ${label}`);
};

// chapter I ticks at my NEXT main1 (turn 3): lore chip appears
await drive(
  () => ((window.__game.debugState.fields.battlefield.player_1.find(c => c.entityId === 'fable_of_the_mirror_breaker')?.counters?.lore ?? 0) >= 1),
  'chapter I',
);
const chip = await page.evaluate(() => {
  const fab = window.__game.debugState.fields.battlefield.player_1.find(c => c.entityId === 'fable_of_the_mirror_breaker');
  return window.__game.table.permSprites.get(fab.id)?.chips?.text ?? '';
});
console.log('lore chip:', JSON.stringify(chip));
if (!chip.includes('Ch.I')) fail(`lore chip should show Ch.I, got '${chip}'`);

// ride through to chapter III: the saga leaves, Reflection of Kiki-Jiki arrives
await drive(
  () => window.__game.debugState.fields.battlefield.player_1.some(c => c.entityId === 'reflection_of_kiki_jiki'),
  'transform into Reflection of Kiki-Jiki',
);
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
const post = await page.evaluate(() => {
  const kiki = window.__game.debugState.fields.battlefield.player_1.find(c => c.entityId === 'reflection_of_kiki_jiki');
  const sprite = kiki ? window.__game.table.permSprites.get(kiki.id) : null;
  return { pt: sprite?.ptText?.text ?? null, fableGone: !window.__game.debugState.fields.battlefield.player_1.some(c => c.entityId === 'fable_of_the_mirror_breaker') };
});
console.log('after transform:', JSON.stringify(post));
if (!post.fableGone) fail('the saga should have left the battlefield');
if (!post.pt || !/\d+\/\d+/.test(post.pt)) fail(`Reflection should show live P/T, got '${post.pt}'`);
await page.screenshot({ path: process.env.SCRATCH + '/saga-transformed.png' });
console.log('PASS');
await browser.close();
process.exit(0);
