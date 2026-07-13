// ─── e2e: opponent-hand reveal art upgrades from procedural (batch 12/13) ───
// The user saw fallback art in the Thoughtseize pick even after the first
// fix — the pool renders through the card GRID, whose sprites weren't
// tracked for the lazy-art refresh until bfb0842. This drives the real
// flow: scenario-injected cards (outside any deck preload scope), the
// duress pick opens, and every pool face must upgrade to real art.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-tseize', JSON.stringify({
    fields: {
      battlefield: { player_1: [{ id: 'sw1', entityId: 'swamp', counters: { tapped: false } }] },
      hand: {
        player_1: ['thoughtseize'],
        // Opponent hand: a land (visible-but-restricted) + two nonlands —
        // none of these ids are in any configured deck, so their art is
        // OUTSIDE the preload scope and must lazy-upgrade in the overlay.
        player_2: ['island', 'sunspine_lynx', 'omniscience'],
      },
    },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&scenario=tseize&seed=ts1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

// Cast Thoughtseize at the OPPONENT directly off the host's offer list (the
// pick UI is what's under test, not the cast gesture).
const cast = await page.evaluate(() => {
  const offer = window.__game.match.actions.find(a =>
    a.type === 'CAST_SPELL' && Array.isArray(a.payload?.targets) && a.payload.targets[0] === 'player_2');
  if (!offer) return false;
  window.__game.match.submit(offer);
  return true;
});
if (!cast) fail('no Thoughtseize cast offer targeting player_2');
await page.waitForFunction(() => (window.__game.debugState.fields.pending_choices ?? []).some(c => c.entityId === 'duress_pick'), null, { timeout: 10000 })
  .catch(() => fail('duress pick never posted'));
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

// The overlay must show the WHOLE hand (3 cards incl. the land) and every
// face must reach real art (lazy fetch + the overlay's refresh hook).
const verdict = await page.waitForFunction(() => {
  const ov = window.__game.choices;
  const sprites = ov?.builtSprites ?? [];
  if (sprites.length < 3) return null;
  const procedural = sprites.filter(sp => sp.artProcedural).length;
  return procedural === 0 ? { count: sprites.length } : null;
}, null, { timeout: 15000, polling: 250 }).then(h => h.jsonValue()).catch(() => null);
if (!verdict) {
  const state = await page.evaluate(() => ({
    n: window.__game.choices?.builtSprites?.length,
    procedural: (window.__game.choices?.builtSprites ?? []).filter(sp => sp.artProcedural).map(sp => sp.artKey),
  }));
  fail(`overlay art never upgraded: ${JSON.stringify(state)}`);
}
console.log(`PASS (pool of ${verdict.count}, all real art)`);
await browser.close();
process.exit(0);
