// MTG adapter e2e: hotseat mulligan keep, a land drop and a cast through REAL
// hand-carry UI clicks, then bulk priority passing via the debug surface to
// ride the turn to completion. Boots ?testmode=1 (zero-anim + cheap render):
// the turn rate is limited by engine+render, not animation pacing.
// Run: node e2e/mtg.mjs [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const URL = (process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&seed=mtg-e2e-1&testmode=1';
const OUT = process.env.SHOT_DIR ?? 'e2e/shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', e => console.log('PAGEERROR:', e.message));

const state = () =>
  page.evaluate(() => {
    const s = window.__game.debugState;
    return {
      phase: s.turnState.phaseId,
      turn: s.turnState.turnNumber,
      active: s.turnState.activePlayerId,
      priority: s.counters.priority,
      viewer: s.viewerId,
      pending: s.fields.pending_choices.map(c => c.entityId),
      stack: s.fields.stack.length,
      hand1: (s.fields.hand.player_1 || []).length,
      bf1: (s.fields.battlefield.player_1 || []).map(c => c.entityId),
      over: s.counters.game_over,
    };
  });
const shot = name => page.screenshot({ path: `${OUT}/${name}.png` });
// Sync signal: the last injected/clicked action has drained (animation queue
// clear). Instant under testmode; correct under any pacing. Replaces fixed
// post-action settle sleeps.
const settle = (ms = 8000) =>
  page.waitForFunction(() => !window.__game.busy || window.__game.debugState.counters.game_over,
    null, { timeout: ms, polling: 100 }).catch(() => {});
// Locate a hand card's LIVE sprite center by instance id (falling back to
// entityId) — walk table.handSprites, never a hand-fan formula. The old formula
// (700 + (i-(n-1)/2)*gap, 828) drifted ~240px off the real fan and the carry
// click missed the card entirely.
const handPos = sel => page.evaluate(s => {
  const sp = window.__game.table.handSprites.find(x => x.card?.id === s.id)
    ?? window.__game.table.handSprites.find(x => x.card?.entityId === s.entityId);
  return sp ? { x: sp.x, y: sp.y } : null;
}, sel);

await page.goto(URL);
await page.waitForFunction(() => !!window.__game, undefined, { timeout: 30000 });
// mulligan overlay up — sync-await, not a fixed slide-in sleep. The London
// mulligan posts BOTH seats' choices into the view (pending length 2 at boot).
await page.waitForFunction(() => (window.__game?.debugState?.fields.pending_choices?.length ?? 0) > 0, undefined, { timeout: 30000 });
await settle();
console.log('M0 (P1 mulligan):', JSON.stringify(await state()));
await shot('m1-mulligan');

// keep our hand via the real button (the KEEP sits at STAGE_W/2-190, ~930 —
// the coord hotseat.mjs drives too); the BOT answers its own mulligan and
// auto-pass carries us through the empty pre-main priority windows.
await page.mouse.click(960 - 190, 930);
await page.waitForFunction(() => {
  const s = window.__game.debugState;
  return s.turnState.phaseId === 'main1' && s.counters.priority === 'player_1' && !window.__game.busy;
}, undefined, { timeout: 30000 });
const atMain = await state();
const mainTurn = atMain.turn;
console.log('M3 (main1 via auto-pass):', JSON.stringify(atMain));
await shot('m2-main1');

// ── land drop via a REAL hand-carry click (locate the live sprite) ──
const land = await page.evaluate(() => {
  const g = window.__game;
  const offer = g.debugActions.find(a => a.type === 'PLAY_LAND');
  if (!offer) return null;
  const card = (g.debugState.fields.hand[g.debugState.viewerId] || []).find(c => c.id === offer.payload.cardId);
  return { id: offer.payload.cardId, entityId: card?.entityId ?? null };
});
if (land) {
  const bfBefore = atMain.bf1.length;
  const p = await handPos(land);
  if (!p) { console.log('FAIL: no hand sprite for the offered land', JSON.stringify(land)); await browser.close(); process.exit(1); }
  await page.mouse.click(p.x, p.y - 10);          // pick the land up (carry)
  await page.mouse.move(940, 600, { steps: 8 });
  await page.mouse.click(940, 600);               // drop on the battlefield = play
  await page.waitForFunction(n => !window.__game.busy && window.__game.debugState.fields.battlefield.player_1.length > n,
    bfBefore, { timeout: 15000 })
    .catch(() => { console.log('FAIL: land carry-click did not reach the battlefield (hand-sprite locate)'); });
  console.log('M4 (after real land drop):', JSON.stringify((await state()).bf1));
} else {
  console.log('M4 skipped: no PLAY_LAND offered at main1');
}

// ── cast via a REAL hand-carry click: an untargeted, optionless spell casts
// without a picker (auto-payment CR 601 taps sources during the cast) ──
const cast = await page.evaluate(() => {
  const g = window.__game;
  const hand = g.debugState.fields.hand[g.debugState.viewerId] || [];
  for (const card of hand) {
    const cardOffers = g.debugActions.filter(a => a.type === 'CAST_SPELL' && a.payload.cardId === card.id);
    if (cardOffers.length > 0 && cardOffers.every(o => !(o.payload.targets || []).length && !(o.payload.options || []).length)) {
      return { id: card.id, entityId: card.entityId };
    }
  }
  return null;
});
if (cast) {
  console.log('casting (auto-pay, no picker):', cast.entityId);
  const p = await handPos(cast);
  if (p) {
    await page.mouse.click(p.x, p.y - 10);        // pick the spell up (carry)
    await page.mouse.move(940, 600, { steps: 8 });
    await page.mouse.click(940, 600);             // drop on the battlefield = cast
    await page.waitForFunction(() => window.__game.debugState.fields.stack.length > 0 || !window.__game.busy,
      null, { timeout: 10000 }).catch(() => {});
    console.log('M6 (after real cast drop):', JSON.stringify({ stack: (await state()).stack }));
    await shot('m4-stack');
  }
} else {
  console.log('M6 skipped: no untargeted/optionless cast offered this turn');
}

// ── ride the turn to completion via BULK debug-surface stepping (no sleeps):
// answer any pending choice with its first enumerated offer, resolve the stack
// and pass every priority window; settle on the busy signal each step. This
// replaces the old fixed-300ms pass loop. Stop once the turn advances past our
// main1 (a full turn cycle ran) or the game ends.
for (let i = 0; i < 300; i++) {
  const s = await state();
  if (s.over || s.turn > mainTurn) break;
  await page.evaluate(() => {
    const g = window.__game;
    const choice = g.debugState.fields.pending_choices[0];
    if (choice) {
      const offer = g.debugActions.find(a => a.type === 'SUBMIT_CHOICE' && a.payload.choiceId === choice.id)
        ?? g.debugActions.find(a => a.type === 'SUBMIT_CHOICE');
      if (offer) { g.debugIntent(offer); return; }
    }
    const pass = g.debugActions.find(a => a.type === 'EXCHANGE_PRIORITY');
    if (pass) g.debugIntent(pass);
  });
  await settle();
}
const end = await state();
console.log('M9 (next turn):', JSON.stringify({ turn: end.turn, active: end.active, phase: end.phase, over: end.over }));
await shot('m6-turn2');
await browser.close();

const ok = end.turn > mainTurn && !end.over;
console.log(ok ? 'OK: MTG adapter drove a full turn through the session' : 'FAIL: did not advance past main1');
process.exit(ok ? 0 : 1);
