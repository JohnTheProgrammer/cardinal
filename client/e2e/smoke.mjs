// E2E smoke: boot a deterministic match, pass the mulligan with real clicks,
// play a full human turn with a real drag, let the AI take its turn, and
// screenshot every stage. Run: node e2e/smoke.mjs [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const URL = (process.argv[2] ?? 'http://localhost:4611/') + '?game=hearthstone&seed=demo-e2e-1&testmode=1';
const OUT = process.env.SHOT_DIR ?? 'e2e/shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const logs = [];
const t0 = Date.now();
page.on('console', m => logs.push(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${m.text()}`));
page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message));

const shot = async name => page.screenshot({ path: `${OUT}/${name}.png` });
const state = async () => page.evaluate(() => {
  const s = window.__game.debugState;
  return {
    phase: s.turnState.phaseId,
    active: s.turnState.activePlayerId,
    turn: s.turnState.turnNumber,
    mana: s.counters.mana,
    health: s.counters.health,
    handSizes: { p1: s.fields.hand.player_1.length, p2: s.fields.hand.player_2.length },
    board: { p1: s.fields.battlefield.player_1.map(m => m.entityId), p2: s.fields.battlefield.player_2.map(m => m.entityId) },
    pending: s.fields.pending_choices.length,
    gameOver: s.counters.game_over,
    winner: s.counters.winner,
  };
});
const waitIdle = async (ms = 12000) => {
  // wait until it's the human's main phase and input is possible, or game over
  await page.waitForFunction(
    () => {
      const g = window.__game;
      const s = g.debugState;
      return s.counters.game_over || (s.turnState.activePlayerId === 'player_1' && s.turnState.phaseId === 'main' && !g.busy);
    },
    undefined,
    { timeout: ms }
  ).catch(() => {});
};
// Sync signal: the last injected/clicked action has drained (animation queue
// clear). Replaces fixed post-action settle sleeps — instant under testmode,
// correct under any pacing.
const settle = async (ms = 8000) =>
  page.waitForFunction(
    () => !window.__game.busy || window.__game.debugState.counters.game_over,
    undefined,
    { timeout: ms, polling: 100 }
  ).catch(() => {});

await page.goto(URL);
// Await the mulligan overlay (pending choice up) rather than a fixed slide-in.
await page.waitForFunction(() => window.__game?.debugState?.fields.pending_choices.length === 1, undefined, { timeout: 30000 });
await settle();
console.log('T0 (mulligan up):', JSON.stringify(await state()));
await shot('1-mulligan');

// toggle the first mulligan card, then untoggle, then confirm keep-all
await page.mouse.click(960 - 230, 550); // a card left of center (n=3 → gap ~230)
await page.waitForTimeout(400);
await shot('2-mulligan-marked');
await page.mouse.click(960 - 230, 550);
await page.waitForTimeout(300);
await page.mouse.click(960, 950); // CONFIRM
await settle(); // mulligan resolve + first banner
console.log('T1 (game started):', JSON.stringify(await state()));
await shot('3-turn1');

// human turn 1: play the cheapest playable card via debugIntent (drag verified separately)
const played = await page.evaluate(() => {
  const g = window.__game;
  const s = g.debugState;
  const hand = [...s.fields.hand.player_1].sort((a, b) => a.cost - b.cost);
  const card = hand.find(c => c.cost <= s.counters.mana.player_1 && c.type !== 'weapon');
  if (!card) return null;
  g.debugIntent({ type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: card.id } });
  return card.entityId;
});
console.log('played:', played);
await settle();
await shot('4-after-play');
console.log('T2:', JSON.stringify(await state()));

// end turn via the real button
await page.mouse.click(76, 214);
await page.waitForTimeout(1500);
await shot('5-ai-turn');
await waitIdle(30000);
const raf = await page.evaluate(
  () =>
    new Promise(r => {
      let done = false;
      requestAnimationFrame(() => {
        done = true;
        r('raf-alive');
      });
      setTimeout(() => !done && r('raf-DEAD'), 2000);
    })
);
console.log('RAF check:', raf);
console.log('T3 (back to human):', JSON.stringify(await state()));
await shot('6-turn2');

// drag test: hover the hand, drag first playable card onto the board
const drag = await page.evaluate(() => {
  const g = window.__game;
  const s = g.debugState;
  const hand = s.fields.hand.player_1;
  const card = hand.find(c => c.cost <= s.counters.mana.player_1 && c.type === 'minion');
  return card ? { id: card.id, n: hand.length, i: hand.findIndex(c => c.id === card.id) } : null;
});
if (drag) {
  const spacing = Math.min(118, drag.n > 1 ? 900 / (drag.n - 1) : 0);
  const x = 940 + (drag.i - (drag.n - 1) / 2) * spacing;
  await page.mouse.move(x, 960, { steps: 5 });
  await page.waitForTimeout(400);
  await shot('7-hover');
  // NEW GRIP: a click (no hold) picks the card up sticky…
  await page.mouse.click(x, 960);
  await page.mouse.move(940, 600, { steps: 12 });
  await page.waitForTimeout(300);
  await shot('8-dragging');
  // …and a second click drops it on the board
  await page.mouse.click(940, 600);
  await settle();
  await shot('9-after-drag-play');
  console.log('T4 (after click-move-click play):', JSON.stringify(await state()));
}

// next turn: attack with the played minion via the CLASSIC grip (hold-drag)
await page.mouse.click(76, 214); // end turn
await page.waitForTimeout(1000);
await waitIdle(60000);
const combat = await page.evaluate(() => {
  const s = window.__game.debugState;
  const mine = s.fields.battlefield.player_1;
  const theirs = s.fields.battlefield.player_2;
  const ready = mine.find(m => m.counters && !m.counters.summoningSickness && !m.counters.frozen && m.counters.attacksThisTurn === 0);
  // taunts must be attacked first — aim where the engine will actually allow
  const taunts = ['goldshire_footman', 'senjin_shieldmasta', 'lord_of_the_arena'];
  const tauntIdx = theirs.findIndex(m => taunts.includes(m.entityId));
  return ready
    ? { atkIdx: mine.findIndex(m => m.id === ready.id), n1: mine.length, defIdx: Math.max(tauntIdx, 0), n2: theirs.length, hasDef: theirs.length > 0 }
    : null;
});
if (combat) {
  const ax = 940 + (combat.atkIdx - (combat.n1 - 1) / 2) * 128;
  const dx = combat.hasDef ? 940 + (combat.defIdx - (combat.n2 - 1) / 2) * 128 : 268;
  const dy = combat.hasDef ? 216 : 90; // enemy row or the enemy hero PLATE (player column)
  // click-stage-confirm: press the attacker (stage mode opens), drag-release
  // on the defender STAGES it, then CONFIRM commits (docs/interactions.md)
  await page.mouse.move(ax, 636, { steps: 4 });
  await page.mouse.down();
  await page.mouse.move(dx, dy, { steps: 10 });
  await page.waitForTimeout(250);
  await shot('10-attack-staged');
  await page.mouse.up(); // release on the defender commits (instant-commit sources)
  await settle();
  await shot('11-after-attack');
  console.log('T5 (after stage-commit attack):', JSON.stringify(await state()));
}

// hero power via click-move-click, pressing OFF-CENTER on the button (the
// regression: gesture origin was the button center, so edge-clicks read as
// completed drags and silently cancelled)
const powerReady = await page.evaluate(() => {
  const s = window.__game.debugState;
  return s.turnState.activePlayerId === 'player_1' && !s.counters.hero_power_used.player_1 && s.counters.mana.player_1 >= 2;
});
if (powerReady) {
  const hpBefore = await page.evaluate(() => window.__game.debugState.counters.health.player_2);
  await page.mouse.click(268 + 19, 842 + 9); // ~21px from button center → stage mode
  await page.waitForTimeout(300);
  await shot('13-power-armed');
  await page.mouse.move(268, 90, { steps: 8 });
  await page.mouse.click(268, 90); // staging the enemy hero commits instantly
  await settle();
  const hpAfter = await page.evaluate(() => window.__game.debugState.counters.health.player_2);
  console.log(`T7 (fireblast, stage-commit): enemy ${hpBefore} -> ${hpAfter} ${hpAfter === hpBefore - 1 ? 'OK' : 'FAIL'}`);
}

// inspection: hover a battlefield minion, expect the full-card preview
const inspect = await page.evaluate(() => {
  const s = window.__game.debugState;
  for (const [pid, y] of [['player_1', 636], ['player_2', 216]]) {
    const row = s.fields.battlefield[pid];
    if (row.length > 0) return { i: 0, n: row.length, y };
  }
  return null;
});
if (inspect) {
  const mx = 940 + (inspect.i - (inspect.n - 1) / 2) * 128;
  await page.mouse.move(mx, inspect.y, { steps: 4 });
  await page.waitForTimeout(900);
  await shot('12-inspect');
  console.log('T6: hovered a board minion for the inspector');
}

// restart mid-game (the Play Again path): the old table's ticker listeners
// must be cleaned up — errors here mean something is animating a corpse
await page.evaluate(() => window.__game.debugRestart());
await page.waitForFunction(() => window.__game?.debugState?.fields.pending_choices.length === 1, undefined, { timeout: 15000 }).catch(() => {});
await settle();
const afterRestart = await state();
console.log('T8 (after restart):', JSON.stringify({ pending: afterRestart.pending, turn: afterRestart.turn, over: afterRestart.gameOver }));
await shot('13-after-restart');

console.log('--- console (all) ---');
console.log(logs.filter(l => !l.includes('WebGL') && !l.includes('GPU stall')).join('\n'));
await browser.close();
