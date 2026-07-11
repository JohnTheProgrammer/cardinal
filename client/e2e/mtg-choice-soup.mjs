// ─── e2e: generic candidate soup → generic renderer (no authored enumerator) ─
// legend_rule has NO authored enumerateAnswers and NO client family entry —
// the engine's candidate soup (guard-filtered) must surface exactly the two
// {keep} arms, and the generic card grid must render and resolve them.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-legend', JSON.stringify({
    fields: {
      battlefield: { player_1: [
        { id: 'jaya_old', entityId: 'jaya_fiery_negotiator', counters: { loyalty: 9, activations_loyalty: 0 } },
        { id: 'jaya_new', entityId: 'jaya_fiery_negotiator', counters: { loyalty: 4, activations_loyalty: 0 } },
      ] },
    },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&scenario=legend&seed=l1&testmode=1');
await page.waitForFunction(
  () => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) > 0,
  null, { timeout: 60000 },
).catch(() => fail('legend_rule choice never posted'));
// overlay is laid out synchronously once idle (instant under testmode)
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

const offers = await page.evaluate(() =>
  window.__game.debugActions.filter(a => a.type === 'SUBMIT_CHOICE').map(a => a.payload.answer));
if (offers.length !== 2) fail(`soup should surface exactly the two {keep} arms, got ${JSON.stringify(offers)}`);

// Single-id-key picks STAGE + CONFIRM now (batch 5 D — the confirmation is
// the only executor). Drive by tree-walk (locate-by-real-position rule),
// never raw coordinates.
const staged = await page.evaluate(() => {
  const legal = new Set(window.__game.debugActions
    .filter(a => a.type === 'SUBMIT_CHOICE' && typeof a.payload.answer?.keep === 'string')
    .map(a => a.payload.answer.keep));
  let hit = null;
  const visit = (n) => {
    if (!hit && typeof n.instanceId === 'string' && legal.has(n.instanceId) && n.eventMode === 'static') hit = n;
    (n.children || []).forEach(visit);
  };
  visit(window.__game.choices);
  if (!hit) return false;
  hit.emit('pointertap');
  return true;
});
if (!staged) fail('no interactive legend card to stage');
await page.waitForTimeout(200);
const confirmed = await page.evaluate(() => {
  let hit = null;
  const visit = (n) => {
    if (!hit && typeof n.text === 'string' && n.text.trim().toUpperCase().startsWith('CONFIRM')) hit = n.parent;
    (n.children || []).forEach(visit);
  };
  visit(window.__game.choices);
  if (!hit) return false;
  hit.emit('pointertap');
  return true;
});
if (!confirmed) fail('no CONFIRM after staging the legend pick');
await page.waitForFunction(
  () => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) === 0,
  null, { timeout: 10000 },
).catch(() => fail('legend choice did not resolve'));
const bf = await page.evaluate(() => window.__game.debugState.fields.battlefield.player_1.map(c => c.id));
if (bf.length !== 1) fail('exactly one Jaya should survive');
console.log('PASS');
await browser.close();
process.exit(0);
