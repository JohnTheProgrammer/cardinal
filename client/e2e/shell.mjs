// Setup-shell e2e: pick game + swap decks, start; then build/save a custom
// deck and play it. DOM-driven. Run: node e2e/shell.mjs (vite preview :4611)
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://localhost:4611/';
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', e => console.log('PAGEERROR:', e.message));

// ── scenario 1: MTG with swapped decks ──────────────────────────────────────
await page.goto(BASE);
await page.waitForSelector('#cgc-setup', { timeout: 30000 });
console.log('S0: setup shell visible');

await page.click('#cgc-setup .tabs button[data-game="mtg"]');
await page.selectOption('#cgc-deck-you', { label: 'Red Aggro (built-in)' });
await page.selectOption('#cgc-deck-ai', { label: 'Blue Tempo (built-in)' });
await page.fill('#cgc-seed', 'shell-e2e-1');
await page.click('#cgc-start');
await page.waitForFunction(() => !!window.__game, undefined, { timeout: 60000 });
await page.waitForTimeout(1200);

const s1 = await page.evaluate(() => {
  const s = window.__game.debugState;
  const RED = new Set(['heartfire_hero', 'screaming_nemesis', 'monstrous_rage', 'witchstalker_frenzy', 'rockface_village', 'manifold_mouse', 'emberheart_challenger', 'mountain', 'hired_claw', 'lightning_strike', 'monastery_swiftspear', 'shock', 'burst_lightning']);
  const hand = (s.fields.hand.player_1 || []).map(c => c.entityId);
  return { handIsRed: hand.every(id => RED.has(id)), hand, deckSize: (s.fields.deck.player_1 || []).length };
});
console.log('S1 (deck swap):', JSON.stringify(s1));
if (!s1.handIsRed || s1.deckSize !== 53) {
  console.log('FAIL: player deck swap did not take effect');
  process.exit(1);
}

// ── scenario 2: build + save a custom HS deck, then play it ────────────────
await page.goto(BASE);
await page.waitForSelector('#cgc-setup', { timeout: 30000 });
await page.click('#cgc-new-deck');
await page.waitForSelector('#cgc-pool', { timeout: 10000 });

// pick the first 15 pool cards, two copies each = a legal 30
const picked = await page.evaluate(() => {
  const items = [...document.querySelectorAll('#cgc-pool li')].slice(0, 15);
  for (const li of items) {
    li.click();
    li.click();
  }
  return items.map(li => li.dataset.card);
});
await page.fill('#cgc-deck-name', 'E2E Special');
const status = await page.textContent('#cgc-deck-status');
console.log('S2 (deck built):', status?.trim(), `${picked.length} distinct`);
await page.click('#cgc-save-deck');
await page.waitForSelector('#cgc-deck-you', { timeout: 10000 });

await page.selectOption('#cgc-deck-you', { label: 'E2E Special' });
await page.fill('#cgc-seed', 'shell-e2e-2');
await page.click('#cgc-start');
await page.waitForFunction(() => !!window.__game, undefined, { timeout: 60000 });
await page.waitForTimeout(1200);

const s3 = await page.evaluate(allowed => {
  const s = window.__game.debugState;
  const set = new Set(allowed);
  const hand = (s.fields.hand.player_1 || []).map(c => c.entityId);
  return { handOk: hand.every(id => set.has(id)), hand, pending: s.fields.pending_choices.length };
}, picked);
console.log('S3 (custom deck in play):', JSON.stringify(s3));

// persistence across reload
await page.goto(BASE);
await page.waitForSelector('#cgc-setup', { timeout: 30000 });
const persisted = await page.evaluate(() =>
  [...document.querySelectorAll('#cgc-deck-you option')].some(o => o.textContent === 'E2E Special'));
console.log('S4 (persisted):', persisted);

await browser.close();
const ok = s1.handIsRed && s3.handOk && persisted;
console.log(ok ? 'OK: shell drives game choice, deck choice, deck building' : 'FAIL');
process.exit(ok ? 0 : 1);
