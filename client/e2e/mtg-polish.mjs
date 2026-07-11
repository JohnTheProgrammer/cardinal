// ─── e2e: seen-cards memory (A) + scroll/filter grid (B) ────────────────────
// A: Thoughtseize reveals the opponent's hand; after taking a card the client
//    REMEMBERS the rest (👁 chip / SeenCards) even though the hand re-hides.
// B: an unrestricted tutor over a 30-card library renders the scrolling grid;
//    typing "ponder" filters it to one card; clicking it tutors it to hand.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
const BASE = process.argv[2] ?? 'http://localhost:4611/';

// ── A: seen-cards memory ──
{
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));
  await page.addInitScript(() => {
    localStorage.setItem('cgc-scenario-seen', JSON.stringify({
      fields: {
        hand: { player_1: ['thoughtseize'] },
        battlefield: { player_1: [{ id: 'sw0', entityId: 'swamp', counters: { tapped: false } }] },
      },
    }));
  });
  await page.goto(BASE + '?game=mtg&scenario=seen&seed=sn1&testmode=1');
  await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

  const oppHand = await page.evaluate(() => window.__game.debugState.fields.hand.player_2.length);
  await page.evaluate(() => {
    const g = window.__game;
    const cast = g.debugActions.find(a => a.type === 'CAST_SPELL' && a.payload.targets?.[0] === 'player_2');
    if (cast) g.debugIntent(cast);
  });
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => {
    const pass = window.__game.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
    if (pass) window.__game.debugIntent(pass);
  });
  await page.waitForFunction(() => (window.__game.debugState.fields.pending_choices?.length ?? 0) > 0, null, { timeout: 15000 })
    .catch(() => fail('thoughtseize choice never posted'));
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

  // their hand is revealed while I choose — take the first offered card
  await page.evaluate(() => {
    const g = window.__game;
    const offer = g.debugActions.find(a => a.type === 'SUBMIT_CHOICE' && a.payload.answer?.card);
    if (offer) g.debugIntent(offer);
  });
  await page.waitForFunction(() => (window.__game.debugState.fields.pending_choices?.length ?? 0) === 0, null, { timeout: 10000 });
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

  const mem = await page.evaluate(() => ({
    known: window.__game.table.seen?.forZone('player_2', 'hand').map(s => s.name) ?? [],
    hidden: window.__game.debugState.fields.hand.player_2.every(c => c.entityId === ''),
  }));
  console.log('A memory:', JSON.stringify(mem));
  // (whether the engine retracts the reveal is its business — the memory
  // must hold the unseized cards either way)
  if (mem.known.length !== oppHand - 1) fail(`should remember ${oppHand - 1} cards, got ${mem.known.length}`);
  await page.screenshot({ path: process.env.SCRATCH + '/seen-chip.png' });
  console.log('OK-A: memory kept the unseized cards');
  await page.close();
}

// ── B: scroll/filter grid ──
{
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));
  await page.addInitScript(() => {
    const bulk = Array.from({ length: 15 }, () => 'island').concat(Array.from({ length: 14 }, () => 'swamp'));
    localStorage.setItem('cgc-scenario-biggrid', JSON.stringify({
      fields: {
        hand: { player_1: ['demonic_tutor'] },
        battlefield: { player_1: ['s0', 's1'].map(id => ({ id, entityId: 'swamp', counters: { tapped: false } })) },
        deck: { player_1: [...bulk, 'ponder'] },
      },
    }));
  });
  await page.goto(BASE + '?game=mtg&scenario=biggrid&seed=bg1&testmode=1');
  await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => {
    const cast = window.__game.debugActions.find(a => a.type === 'CAST_SPELL');
    if (cast) window.__game.debugIntent(cast);
  });
  // Resolve the tutor by RETRYING the priority pass until the search choice
  // posts — a one-shot pass raced the still-processing cast under tier
  // contention (batch 6 checkpoint flake: standalone-green, tier-red).
  await page.waitForFunction(() => {
    const g = window.__game;
    if ((g.debugState.fields.pending_choices?.length ?? 0) > 0) return true;
    if (!g.busy) {
      const pass = g.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
      if (pass) g.debugIntent(pass);
    }
    return false;
  }, null, { timeout: 30000, polling: 250 }).catch(() => fail('tutor choice never posted'));
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
  await page.screenshot({ path: process.env.SCRATCH + '/biggrid.png' });

  // type to filter down to Ponder, then click its card by its REAL on-screen
  // center. A single filtered card stays in grid COLUMN 0 (far left ~x300), it
  // does NOT recenter — the old hard-coded (960-4*138, y) guess missed it and
  // the choice never resolved (this test's bug). Walk the pixi tree for the
  // ponder sprite and click its actual global center.
  await page.keyboard.type('ponder', { delay: 60 });
  await page.waitForTimeout(200); // filter debounce settle
  await page.screenshot({ path: process.env.SCRATCH + '/biggrid-filtered.png' });
  const ponderAt = await page.evaluate(() => {
    let node = window.__game.table; while (node.parent) node = node.parent;
    let hit = null;
    const visit = n => {
      if (n.card?.entityId === 'ponder' && n.eventMode === 'static') {
        const b = n.getBounds();
        hit = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
      (n.children || []).forEach(visit);
    };
    visit(node);
    return hit;
  });
  if (!ponderAt) fail('filtered ponder card sprite not found on screen');
  await page.mouse.click(ponderAt.x, ponderAt.y);
  // Single-id-key picks STAGE + CONFIRM now (batch 5 D — the confirmation is
  // the only executor): the card click must NOT commit on its own.
  await page.waitForTimeout(200);
  const stillPending = await page.evaluate(
    () => (window.__game.debugState.fields.pending_choices?.length ?? 0) > 0);
  if (!stillPending) fail('filtered card click committed WITHOUT confirm — staging law broken');
  const confirmed = await page.evaluate(() => {
    let hit = null;
    const visit = n => {
      if (!hit && typeof n.text === 'string' && n.text.trim().toUpperCase().startsWith('CONFIRM')) hit = n.parent;
      (n.children || []).forEach(visit);
    };
    visit(window.__game.choices);
    if (!hit) return false;
    hit.emit('pointertap');
    return true;
  });
  if (!confirmed) fail('no CONFIRM after staging the filtered pick');
  await page.waitForFunction(() => (window.__game.debugState.fields.pending_choices?.length ?? 0) === 0, null, { timeout: 10000 })
    .catch(() => fail('staged filtered pick did not resolve after CONFIRM'));
  const hand = await page.evaluate(() => window.__game.debugState.fields.hand.player_1.map(c => c.entityId));
  console.log('B hand:', JSON.stringify(hand));
  if (!hand.includes('ponder')) fail('ponder should be tutored to hand via the filtered grid');
  console.log('OK-B: scroll grid rendered, filter narrowed, pick resolved');
  await page.close();
}
console.log('PASS');
await browser.close();
process.exit(0);
