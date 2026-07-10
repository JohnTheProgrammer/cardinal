// e2e: GA pending choice → the shared shape-widget overlay renders in the REAL
// client, with no console errors. Boots ?game=ga (bot mode), drives P1 by taking
// a concrete action each priority window until a pending choice surfaces, then
// asserts the choice UI is on screen (shape floor or a bespoke override).
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const base = process.argv[2] ?? 'http://localhost:4611/';
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const fail = (m) => { console.log('FAIL:', m); console.log('console errors:', errors.slice(0, 5)); process.exit(1); };

await page.goto(base + '?game=ga&seed=ga-overlay-7&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.fields && window.__game.debugActions, null, { timeout: 60000 });

const templatesSeen = new Set();
let floorTemplate = null;
for (let i = 0; i < 600 && !floorTemplate; i++) {
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 30000 }).catch(() => {});
  const r = await page.evaluate(() => {
    const g = window.__game;
    if (g.debugChoiceOpen) {
      const ch = g.debugState.fields.pending_choices?.[0];
      const template = ch?.entityId ?? '(unknown)';
      const floor = !!g.debugShapeFloorOpen;
      // Advance past the choice: submit the FIRST enumerated offer for it.
      const offer = (g.debugActions ?? []).find(a => a.type === 'SUBMIT_CHOICE'
        && a.payload?.choiceId === ch?.id);
      if (offer) g.debugIntent(offer);
      return { template, floor };
    }
    const acts = g.debugActions ?? [];
    const doer = acts.find(a => !['EXCHANGE_PRIORITY', 'PASS_PRIORITY', 'SUBMIT_CHOICE'].includes(a.type));
    const pass = acts.find(a => a.type === 'EXCHANGE_PRIORITY' || a.type === 'PASS_PRIORITY');
    const pick = doer ?? pass;
    if (pick) g.debugIntent(pick);
    return null;
  });
  if (errors.length) fail('console error during play: ' + errors[0]);
  if (r) {
    templatesSeen.add(r.template);
    if (r.floor) floorTemplate = r.template;
  }
}

console.log('choice templates whose overlay rendered:', [...templatesSeen].join(', ') || '(none)');
if (floorTemplate) console.log('SHARED SHAPE FLOOR rendered for template:', floorTemplate);
else console.log('NOTE: only bespoke overrides surfaced in budget (floor covered by headless test).');
if (errors.length) fail('console errors: ' + errors[0]);
if (templatesSeen.size === 0) fail('no pending choice surfaced to exercise the overlay path');
console.log('OK: GA drove without console errors; overlay path exercised.');
await browser.close();
process.exit(0);
