// ─── e2e: MTG generic enumerated-choice renderer ─────────────────────────────
// Verify: generic pick-one choice renderer driven by engine-enumerated answers.
// Cast Demonic Tutor (unrestricted search) → overlay should show the whole
// library as a clickable card grid; click Counterspell → it lands in hand.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
page.on('console', msg => { if (msg.type() === 'error') console.log('[page error]', msg.text()); });

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-enumcheck', JSON.stringify({
    fields: {
      hand: { player_1: ['demonic_tutor'] },
      battlefield: { player_1: [
        { id: 'sw0', entityId: 'swamp', counters: { tapped: false } },
        { id: 'sw1', entityId: 'swamp', counters: { tapped: false } },
      ] },
      deck: { player_1: ['lightning_bolt', 'island', 'swamp', 'ponder', 'brainstorm'] },
    },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&scenario=enumcheck&seed=e1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

// cast the tutor through the debug surface (the carry/cast gesture has its
// own spec — this one exercises the choice renderer)
const castRes = await page.evaluate(() => {
  const cast = window.__game.debugActions.find(a => a.type === 'CAST_SPELL');
  if (!cast) return 'no CAST_SPELL offer';
  window.__game.debugIntent(cast); // probes internally; rejections toast + log
  return 'submitted';
});
if (castRes !== 'submitted') fail(`cast: ${castRes}`);
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
await page.evaluate(() => { // pass priority; the bot passes back and it resolves
  const pass = window.__game.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
  if (pass) window.__game.debugIntent(pass);
});

// spell resolves (bot passes) → search choice posts
await page.waitForFunction(
  () => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) > 0,
  null, { timeout: 20000 },
).catch(() => fail('search choice never posted'));
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {}); // overlay laid out once idle

// the enumerated offers must have reached the client action list
const offers = await page.evaluate(() =>
  window.__game.debugActions.filter(a => a.type === 'SUBMIT_CHOICE').map(a => a.payload.answer));
console.log('SUBMIT_CHOICE offers:', JSON.stringify(offers));
if (offers.length !== 5) fail(`expected 5 enumerated offers (5 cards, no decline), got ${offers.length}`);

await page.screenshot({ path: process.env.SCRATCH + '/enum-choice-grid.png' });

// Single-id-key picks STAGE + CONFIRM now (batch 5 D — the confirmation is
// the only executor). Drive by tree-walk (locate-by-real-position rule),
// never raw coordinates.
const staged = await page.evaluate(() => {
  const ponderId = window.__game.debugState.fields.deck.player_1
    .find(c => c.entityId === 'ponder')?.id;
  let hit = null;
  const visit = (n) => {
    if (!hit && n.instanceId === ponderId && n.eventMode === 'static') hit = n;
    (n.children || []).forEach(visit);
  };
  visit(window.__game.choices);
  if (!hit) return false;
  hit.emit('pointertap');
  return true;
});
if (!staged) fail('no interactive ponder card to stage');
await page.waitForTimeout(200);
const stillPending = await page.evaluate(
  () => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) > 0);
if (!stillPending) fail('card click committed WITHOUT confirm — staging law broken');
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
if (!confirmed) fail('no CONFIRM after staging the tutor pick');
await page.waitForFunction(
  () => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) === 0,
  null, { timeout: 10000 },
).catch(() => fail('choice did not resolve after staging + CONFIRM'));
const hand = await page.evaluate(() => window.__game.debugState.fields.hand.player_1.map(c => c.entityId));
console.log('hand after tutor:', hand);
if (!hand.includes('ponder')) fail('ponder not tutored to hand');
await page.screenshot({ path: process.env.SCRATCH + '/enum-choice-after.png' });
console.log('PASS');
await browser.close();
process.exit(0);
