// ─── e2e: debug undo + direct state editing ──────────────────────────────────
// Boots a scenario, plays a card, undoes it (state must revert), then edits
// full truth directly (no rules processing) and undoes that too. Also checks
// debugTruth exposes the unredacted deck and MTG undo reverts a land drop.

import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };
const base = process.argv[2] ?? 'http://localhost:4611/';

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-undo-lab', JSON.stringify({
    fields: {
      hand: { player_1: ['river_crocolisk'] },
    },
    counters: { mana: { player_1: 10 }, max_mana: { player_1: 10 } },
  }));
});
await page.goto(base + '?game=hearthstone&scenario=undo-lab&seed=undo1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.fields && !window.__game.busy, null, { timeout: 60000 });

// U1: play the croc, then undo — hand and board must revert.
const before = await page.evaluate(() => {
  const s = window.__game.debugState;
  const croc = s.fields.hand.player_1.find(c => c.entityId === 'river_crocolisk');
  window.__game.debugIntent({ type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: croc.id } });
  return { hand: s.fields.hand.player_1.length, board: s.fields.battlefield.player_1.length };
});
await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.fields.battlefield.player_1.length === 1, null, { timeout: 30000 });
const undone = await page.evaluate(() => window.__game.debugUndo());
if (!undone) fail('debugUndo returned false with history present');
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 30000 });
const after = await page.evaluate(() => {
  const s = window.__game.debugState;
  return { hand: s.fields.hand.player_1.length, board: s.fields.battlefield.player_1.length };
});
console.log('U1 (undo play):', JSON.stringify({ before, after }));
if (after.board !== 0 || after.hand !== before.hand) fail('undo did not revert the play');

// U2: direct state edit — set enemy health to 7 with no rules processing.
await page.evaluate(() => {
  window.__game.debugEditState(s => { s.counters.health.player_2 = 7; });
});
await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.counters.health.player_2 === 7, null, { timeout: 30000 });
console.log('U2 (state edit): enemy health = 7 in the seat view');

// U3: truth is unredacted (deck cards have real entityIds, not hidden stubs)…
const truth = await page.evaluate(() => {
  const t = window.__game.debugTruth();
  const view = window.__game.debugState;
  return {
    truthDeckNamed: (t.fields.deck.player_1 || []).every(c => typeof c.entityId === 'string' && c.entityId.length > 0),
    viewDeckHidden: (view.fields.deck.player_1 || []).every(c => !c.entityId),
  };
});
console.log('U3 (truth):', JSON.stringify(truth));
if (!truth.truthDeckNamed) fail('debugTruth deck is redacted');
if (!truth.viewDeckHidden) fail('seat view deck is NOT redacted — leak!');

// …and the edit is undoable too.
await page.evaluate(() => window.__game.debugUndo());
await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.counters.health.player_2 !== 7, null, { timeout: 30000 });
console.log('U4 (undo edit): health restored');

// U5: MTG — undo a land drop in bot mode.
await page.goto(base + '?game=mtg&seed=undo2&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.fields && !window.__game.busy, null, { timeout: 60000 });
await page.evaluate(() => {
  // keep both hands (bot's mulligan is host-side; answer ours)
  const g = window.__game;
  const choice = g.debugState.fields.pending_choices[0];
  if (choice) g.debugIntent({ type: 'SUBMIT_CHOICE', playerId: 'player_1', payload: { choiceId: choice.id, answer: { keep: true, bottom: [] } } });
});
await page.waitForFunction(() => {
  const g = window.__game;
  return !g.busy && g.debugActions.some(a => a.type === 'PLAY_LAND');
}, null, { timeout: 60000 });
const mtg = await page.evaluate(async () => {
  const g = window.__game;
  const land = g.debugActions.find(a => a.type === 'PLAY_LAND');
  g.debugIntent(land);
  return { landId: land.payload.cardId };
});
await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.fields.battlefield.player_1.length === 1, null, { timeout: 30000 });
await page.evaluate(() => window.__game.debugUndo());
await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.fields.battlefield.player_1.length === 0, null, { timeout: 30000 });
console.log('U5 (mtg undo): land drop reverted', JSON.stringify(mtg));

console.log('OK: undo + state edit + truth inspection, both games');
await browser.close();
