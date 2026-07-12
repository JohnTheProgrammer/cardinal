// ─── e2e: cast dialog — X stepper (A) + payment picker (B) ──────────────────
// A: Green Sun's Zenith (XG) with three Forests → X picker offers 0/1/2; X=1
//    rides the payload (the search choice only matches mv ≤ 1 green creatures).
// B: Force of Will with no lands → only the pitch shape; the payment picker
//    asks WHICH blue card to exile; the pitched cast counters the spell.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
const BASE = process.argv[2] ?? 'http://localhost:4611/';

// Click a labeled button by its REAL on-screen center. The picker's
// CONFIRM/CANCEL sit at STAGE_W/2 ∓ ~130, not dead-center — a hard-coded (960,y)
// lands in the gap between them and silently does nothing (this test's original
// "zenith did not reach the stack" bug). `minX` skips same-labeled rail buttons.
// Find a labeled button's real on-screen center by walking the pixi tree.
// Returns null if absent (the overlay hasn't rendered yet) — callers POLL.
const findLabel = (page, label, minX = 200) => page.evaluate(({ label, minX }) => {
  if (!window.__game?.table) return null;
  let node = window.__game.table; while (node.parent) node = node.parent;
  const hasText = m => (typeof m.text === 'string' && m.text.trim() === label) || (m.children || []).some(hasText);
  // Match the actual BUTTON, not the full-screen overlay backdrop (also
  // eventMode:'static' and containing every label). Buttons are narrow, so
  // pick the narrowest static container that carries the label and clears the
  // left-rail's same-labeled buttons (minX).
  let best = null;
  const visit = n => {
    if (n.eventMode === 'static' && hasText(n)) {
      const b = n.getBounds();
      const cx = b.x + b.width / 2;
      if (cx >= minX && b.width > 40 && b.width < 400 && (!best || b.width < best.w)) {
        best = { cx, cy: b.y + b.height / 2, w: b.width };
      }
    }
    (n.children || []).forEach(visit);
  };
  visit(node);
  return best;
}, { label, minX });

// Poll until the label RENDERS (an overlay can take several frames to appear,
// arbitrarily long under concurrent-tier CPU contention), then click its real
// center. Polling — not a fixed sleep — is what makes this contention-proof:
// the standalone "no CONFIRM button" flake was a 250ms sleep racing the picker.
const waitLabel = async (page, label, minX = 200, timeout = 15000) => {
  const t0 = Date.now();
  for (;;) {
    const at = await findLabel(page, label, minX);
    if (at) return at;
    if (Date.now() - t0 > timeout) fail(`no on-screen button labeled ${label} (waited ${timeout}ms)`);
    await page.waitForTimeout(50);
  }
};
const clickLabel = async (page, label, minX = 200) => {
  const at = await waitLabel(page, label, minX);
  await page.mouse.click(at.cx, at.cy);
};

// Carry a hand card onto the battlefield and drop it, RETRYING the whole gesture
// until it "takes" — i.e. `readyLabel` (the cast/X/payment picker's CONFIRM)
// renders. The sticky pick-up click occasionally no-ops (a synthetic click can
// land a frame before the hand sprite is interactive, especially under the tier's
// throttled render); a failed drop simply returns the card to hand, so re-picking
// is safe. This is what makes the flow contention-proof rather than flaky.
const carryToField = async (page, entityId, readyLabel = 'CONFIRM') => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const pos = await page.evaluate(id => {
      const s = window.__game.table.handSprites.find(sp => sp.card?.entityId === id);
      return s ? { x: s.x, y: s.y } : null;
    }, entityId);
    if (!pos) { await page.waitForTimeout(150); continue; }   // sprite not laid out yet
    await page.mouse.click(pos.x, pos.y - 10);                 // sticky pick-up
    await page.mouse.move(940, 600, { steps: 8 });
    await page.mouse.click(940, 600);                          // drop on battlefield
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) {                           // did the picker open?
      if (await findLabel(page, readyLabel)) return;
      await page.waitForTimeout(100);
    }
    // drop didn't take — press Escape to clear any half-open carry, then retry
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(150);
  }
  fail(`carry-drop of ${entityId} never opened ${readyLabel}`);
};

// ── A: X stepper ──
{
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));
  await page.addInitScript(() => {
    localStorage.setItem('cgc-scenario-xcast', JSON.stringify({
      fields: {
        hand: { player_1: ['green_suns_zenith'] },
        battlefield: { player_1: ['f0', 'f1', 'f2'].map(id => ({ id, entityId: 'forest', counters: { tapped: false } })) },
        deck: { player_1: ['birds_of_paradise', 'basking_rootwalla', 'lightning_bolt', 'island'] },
      },
    }));
  });
  await page.goto(BASE + '?game=mtg&scenario=xcast&seed=x1&testmode=1');
  await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000, polling: 250 });
  await page.waitForTimeout(500);

  // carry the zenith onto the battlefield → X picker (0/1/2). The retry helper
  // both waits for the X picker to RENDER and re-drops if the sticky pick-up
  // no-opped (the old fixed 500ms sleep raced the overlay under contention → the
  // X-option click landed on nothing → "no CONFIRM button" downstream).
  await carryToField(page, 'green_suns_zenith', 'CONFIRM');
  await page.screenshot({ path: process.env.SCRATCH + '/x-picker.png' });
  // Pick X = 1 by REAL position (batch 8: the last raw coordinate in this
  // flow — under 4-way contention it missed the panel, leaving the picker
  // CONFIRM disabled and the cast never firing; tier-red, standalone-green).
  await clickLabel(page, 'X = 1');
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000, polling: 250 }).catch(() => {});
  await clickLabel(page, 'CONFIRM');  // picker CONFIRM (real position, not dead-center)
  // Since batch 8 J your own cast AUTO-RESOLVES (stack===1 is TRANSIENT and a
  // contention-slow poll can miss it entirely — the tier-red mechanism):
  // accept the downstream evidence too (the zenith search choice).
  // 30s: under 4-way SwiftShader contention the PAGE MAIN THREAD can freeze
  // for 10s+ (measured — the post-timeout dump showed the predicate already
  // true); no polling mode survives a blocked main thread, only patience.
  // The runner's silence watchdog still catches real hangs.
  await page.waitForFunction(() => window.__game.debugState.fields.stack.length >= 1
    || (window.__game.debugState.fields.pending_choices?.length ?? 0) > 0, null, { timeout: 30000, polling: 250 })
    .catch(async () => {
      const dump = await page.evaluate(() => ({
        stack: window.__game.debugState.fields.stack.length,
        pending: window.__game.debugState.fields.pending_choices.map(c => c.entityId),
        handIds: window.__game.debugState.fields.hand.player_1.map(c => c.entityId),
        gy: window.__game.debugState.fields.graveyard.player_1.map(c => c.entityId),
        pickerChildren: window.__game.table.pickerLayer?.children?.length ?? -1,
        mode: window.__game.table.mode?.kind,
        phase: window.__game.debugState.turnState.phaseId,
        prio: window.__game.debugState.counters.priority,
      }));
      await page.screenshot({ path: process.env.SCRATCH + '/zenith-fail.png' });
      fail('zenith did not reach the stack — ' + JSON.stringify(dump));
    });
  // resolve
  await page.evaluate(async () => {
    const g = window.__game;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 10 && g.debugState.fields.stack.length > 0; i++) {
      g.debugIntent({ type: 'EXCHANGE_PRIORITY', playerId: g.debugState.counters.priority });
      await sleep(150);
    }
  });
  await page.waitForFunction(() => (window.__game.debugState.fields.pending_choices?.length ?? 0) > 0, null, { timeout: 30000, polling: 250 })
    .catch(() => fail('zenith search never posted'));
  await page.waitForTimeout(600);
  const offers = await page.evaluate(() =>
    window.__game.debugActions.filter(a => a.type === 'SUBMIT_CHOICE').map(a => a.payload.answer));
  console.log('A offers:', JSON.stringify(offers));
  // X=1 → only the two mv-1 green creatures + fail-to-find. X=0 would offer only null.
  if (offers.length !== 3) fail(`X=1 search should offer 2 creatures + decline, got ${offers.length}`);
  // Search family (dogfood batch 3): whole-deck pile, tap STAGES a legal find
  // (no submit), green CONFIRM commits. Drive by tree-walk, never coordinates.
  const staged = await page.evaluate(() => {
    const legal = new Set(window.__game.debugActions
      .filter(a => a.type === 'SUBMIT_CHOICE' && typeof a.payload.answer?.cardId === 'string')
      .map(a => a.payload.answer.cardId));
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
  if (!staged) fail('no interactive legal find in the search pile');
  await page.waitForTimeout(200);
  const confirmed = await page.evaluate(() => {
    let hit = null;
    const visit = (n) => {
      if (!hit && typeof n.text === 'string' && n.text.trim().toUpperCase() === 'CONFIRM') hit = n.parent;
      (n.children || []).forEach(visit);
    };
    visit(window.__game.choices);
    if (!hit) return false;
    hit.emit('pointertap');
    return true;
  });
  if (!confirmed) fail('search CONFIRM button not found after staging');
  await page.waitForFunction(() => (window.__game.debugState.fields.pending_choices?.length ?? 0) === 0, null, { timeout: 10000, polling: 250 });
  const bf = await page.evaluate(() =>
    window.__game.debugState.fields.battlefield.player_1.map(c => c.entityId));
  if (!bf.includes('birds_of_paradise') && !bf.includes('basking_rootwalla')) fail('tutored creature not on battlefield');
  console.log('OK-A: X stepper → X rode the payload → grid pick resolved');
  await page.close();
}

// ── B: payment picker (Force of Will pitch) ──
{
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));
  await page.addInitScript(() => {
    localStorage.setItem('cgc-scenario-fow', JSON.stringify({
      fields: {
        hand: { player_1: ['lightning_bolt', 'force_of_will', 'brainstorm', 'spectral_sailor'] },
        battlefield: { player_1: [{ id: 'mt0', entityId: 'mountain', counters: { tapped: false } }] },
      },
    }));
  });
  await page.goto(BASE + '?game=mtg&scenario=fow&seed=f1&testmode=1');
  await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000, polling: 250 });
  await page.waitForTimeout(500);
  // FULL control from here (the 'f' hotkey): since batch 8 J your own fresh
  // cast auto-passes even at the marked main, so the bait bolt would RESOLVE
  // (correctly!) before FoW could be carried out to counter it. This scenario
  // needs the bolt to SIT on the stack — that is full control's job.
  await page.keyboard.press('f');
  await page.waitForTimeout(150);

  // put a bolt on the stack (debug path — the dialog under test is FoW's)
  await page.evaluate(() => {
    const g = window.__game;
    const bolt = g.debugActions.find(a =>
      a.type === 'CAST_SPELL' && a.payload.targets?.[0] === 'player_1'
      && g.debugState.fields.hand.player_1.find(c => c.id === a.payload.cardId)?.entityId === 'lightning_bolt');
    g.debugIntent(bolt);
  });
  await page.waitForFunction(() => window.__game.debugState.fields.stack.length === 1, null, { timeout: 10000, polling: 250 })
    .catch(() => fail('bolt did not reach the stack'));
  await page.waitForTimeout(500);

  // carry FoW out → single pitch group → payment picker asks WHICH blue card.
  // Retry helper waits for the payment picker to render + re-drops if needed.
  await carryToField(page, 'force_of_will', 'CONFIRM');
  await page.screenshot({ path: process.env.SCRATCH + '/fow-payment.png' });
  // Pick the pitch card by REAL position (the documented rule — never raw
  // coords): the picker may present the pitch options as labeled buttons
  // ("Exile Brainstorm") OR as a card grid (entity-id answers render as cards
  // since the FoW names-not-images fix) — locate whichever rendered.
  {
    const brainstormId = await page.evaluate(() =>
      window.__game.debugState.fields.hand.player_1.find(c => c.entityId === 'brainstorm')?.id ?? null);
    let clicked = false;
    const t0 = Date.now();
    while (!clicked && Date.now() - t0 < 8000) {
      const at = await findLabel(page, 'Exile Brainstorm')
        ?? await page.evaluate((id) => {   // card-grid form: the brainstorm face
          if (!id || !window.__game?.table) return null;
          let root = window.__game.table; while (root.parent) root = root.parent;
          let hit = null;
          const visit = n => {
            if (n.instanceId === id && n.eventMode === 'static' && n.visible !== false) {
              const b = n.getBounds();
              hit = { cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
            }
            (n.children || []).forEach(visit);
          };
          visit(root);
          return hit;
        }, brainstormId);
      if (at) { await page.mouse.click(at.cx, at.cy); clicked = true; break; }
      await page.waitForTimeout(100);
    }
    if (!clicked) fail('pitch option (Exile Brainstorm) never rendered as button or card');
  }
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000, polling: 250 }).catch(() => {});
  // A CONFIRM may follow (button-row picker confirms; a card grid submits on tap)
  if (await findLabel(page, 'CONFIRM')) await clickLabel(page, 'CONFIRM');

  // The bolt is FoW's ONLY legal target, so target mode arrives with it
  // PRE-STAGED (auto-compose-never-auto-submit, user decision 2026-07-10:
  // a lone legal target is composed + staged but an explicit CONFIRM still
  // commits — clicking the staged sprite would TOGGLE it back off). Wait
  // briefly in case a direct path commits; else drive the staged CONFIRM.
  const direct = await page.waitForFunction(() => window.__game.debugState.fields.stack.length === 2,
    null, { timeout: 4000, polling: 250 }).then(() => true).catch(() => false);
  if (!direct) {
    const sp = await page.evaluate(() => {
      const s = window.__game.table.stackSprites[0];
      if (!s) return null;
      const gp = s.getGlobalPosition();
      return { x: gp.x, y: gp.y };
    });
    if (!sp) fail('no stack sprite to target'); // sanity: the bolt renders (it is pre-staged)
    await page.waitForTimeout(300);
    // staging CONFIRM lives on the left rail (x < 200) — locate it for real
    const rail = await page.evaluate(() => {
      if (!window.__game?.table) return null;
      let root = window.__game.table; while (root.parent) root = root.parent;
      let best = null;
      const hasText = (m, l) => (typeof m.text === 'string' && m.text.trim() === l) || (m.children || []).some(c => hasText(c, l));
      const visit = n => {
        if (n.eventMode === 'static' && hasText(n, 'CONFIRM')) {
          const b = n.getBounds();
          const cx = b.x + b.width / 2;
          if (cx < 200 && b.width > 40 && b.width < 400 && (!best || b.width < best.w)) best = { cx, cy: b.y + b.height / 2, w: b.width };
        }
        (n.children || []).forEach(visit);
      };
      visit(root);
      return best;
    });
    if (!rail) fail('no staging CONFIRM on the rail');
    await page.mouse.click(rail.cx, rail.cy);
    await page.waitForFunction(() => window.__game.debugState.fields.stack.length === 2, null, { timeout: 10000, polling: 250 })
      .catch(() => fail('FoW did not reach the stack'));
  }

  const mid = await page.evaluate(() => ({
    exiled: (window.__game.debugState.fields.exile.player_1 || []).map(c => c.entityId),
    life: window.__game.debugState.counters.health.player_1,
  }));
  console.log('B after cast:', JSON.stringify(mid));
  if (!mid.exiled.includes('brainstorm')) fail('the CHOSEN pitch card (brainstorm) was not exiled');
  if (mid.life !== 19) fail('pitch should cost 1 life');

  // resolve: FoW counters the bolt
  await page.evaluate(async () => {
    const g = window.__game;
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 12 && g.debugState.fields.stack.length > 0; i++) {
      g.debugIntent({ type: 'EXCHANGE_PRIORITY', playerId: g.debugState.counters.priority });
      await sleep(150);
    }
  });
  await page.waitForTimeout(400);
  const end = await page.evaluate(() => ({
    stack: window.__game.debugState.fields.stack.length,
    gy: (window.__game.debugState.fields.graveyard.player_1 || []).map(c => c.entityId),
    life: window.__game.debugState.counters.health.player_1,
  }));
  console.log('B end:', JSON.stringify(end));
  if (end.stack !== 0) fail('stack should be empty');
  if (!end.gy.includes('lightning_bolt')) fail('bolt should be countered to the graveyard');
  if (end.life !== 19) fail('bolt must NOT have resolved (life 19 = only the pitch)');
  console.log('OK-B: pitch method surfaced, payment picker chose the pitch card, counter resolved');
  await page.close();
}
console.log('PASS');
await browser.close();
process.exit(0);
