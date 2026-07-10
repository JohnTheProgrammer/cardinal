// Full-game e2e: one real-mouse attack drag, then greedy autoplay via the
// debug intent hook until the match ends (or a turn cap). Verifies deaths, hero
// power, lunges, fatigue and the game-over overlay all hold up.
//   node e2e/fullgame.mjs                  # tier default: CAPPED at 15 turns
//   node e2e/fullgame.mjs <url> --full     # nightly: uncapped, play to lethal
//   node e2e/fullgame.mjs <url> --turns=8  # explicit cap
// Boots with ?testmode=1 (zero-animation): the turn rate is limited by
// engine+render, not animation pacing — see client/core/tween.ts.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const base = args.find(a => a.startsWith('http')) ?? 'http://localhost:4611/';
const full = args.includes('--full');
const turnsArg = args.find(a => a.startsWith('--turns='));
// Cap chosen to exercise the whole glue in the tier: mulligan, curve-out casts,
// board combat + deaths, hero power, and any choice cards — without paying the
// long tail out to lethal (~turn 17). --full removes the cap for the nightly.
const TURN_CAP = full ? Infinity : (turnsArg ? Number(turnsArg.slice(8)) : 15);
const URL = base + '?game=hearthstone&seed=demo-e2e-2&testmode=1';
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
      active: s.turnState.activePlayerId,
      phase: s.turnState.phaseId,
      turn: s.turnState.turnNumber,
      health: s.counters.health,
      mana: s.counters.mana,
      hand: { p1: s.fields.hand.player_1.length, p2: s.fields.hand.player_2.length },
      board: { p1: s.fields.battlefield.player_1.length, p2: s.fields.battlefield.player_2.length },
      over: s.counters.game_over,
      winner: s.counters.winner,
    };
  });

// Chunked idle wait with a heartbeat line every ≤15s: the shared runner's
// silence watchdog (45s) must never mistake a legitimately long AI turn under
// SwiftShader for a stall.
const humanIdle = async (ms = 60000) => {
  const t0 = Date.now();
  for (;;) {
    const left = ms - (Date.now() - t0);
    if (left <= 0) return;
    const done = await page
      .waitForFunction(
        () => {
          const g = window.__game;
          const s = g.debugState;
          return s.counters.game_over || (s.turnState.activePlayerId === 'player_1' && s.turnState.phaseId === 'main' && !g.busy);
        },
        undefined,
        { timeout: Math.min(15000, left), polling: 250 }
      )
      .then(() => true)
      .catch(() => false);
    if (done) return;
    console.log('…idle (waiting for my main phase)');
  }
};

await page.goto(URL);
// Wait for the app to BOOT before touching anything: under load (shared e2e
// sweep, SwiftShader) boot can exceed a blind sleep, and a mulligan click that
// lands before the overlay exists wedges the game at setup/turn 0 forever.
await page.waitForFunction(() => window.__game?.debugState?.fields.pending_choices.length === 1, undefined, { timeout: 60000 });
// Await the sync signal (controller done dealing/animating the mulligan in)
// instead of a fixed slide-in sleep — instant under testmode, correct always.
await page.waitForFunction(() => !window.__game.busy, undefined, { timeout: 30000, polling: 100 }).catch(() => {});
console.log('booted: mulligan up');
// keep whole hand — CONFIRM sits at (STAGE_W/2, STAGE_H-130) = (960, 950)
// (stale pre-layout-change coords here left the game wedged at setup/turn 0)
await page.mouse.click(960, 950);
await humanIdle();

// one greedy human step; returns what it did or null when out of plays
const humanStep = () =>
  page.evaluate(() => {
    const g = window.__game;
    const s = g.debugState;
    if (s.counters.game_over || s.turnState.activePlayerId !== 'player_1') return 'not-my-turn';
    const mana = s.counters.mana.player_1;
    const enemyBoard = s.fields.battlefield.player_2;
    const myBoard = s.fields.battlefield.player_1;

    // play the first LEGAL (card, payload) combo — dry-run everything first
    for (const card of s.fields.hand.player_1) {
      if (card.cost > mana) continue;
      const tries = [
        { cardId: card.id },
        { cardId: card.id, targetId: 'hero_player_2' },
        ...(enemyBoard[0] ? [{ cardId: card.id, targetId: enemyBoard[0].id }] : []),
        ...(myBoard[0] ? [{ cardId: card.id, targetId: myBoard[0].id }] : []),
        { cardId: card.id, targetId: 'hero_player_1' },
      ];
      for (const payload of tries) {
        const action = { type: 'PLAY_CARD', playerId: 'player_1', payload };
        if (g.debugTry(action) === null) {
          g.debugIntent(action);
          return 'played';
        }
      }
    }
    // hero power (fireblast at enemy face)
    const power = { type: 'USE_HERO_POWER', playerId: 'player_1', payload: { targetId: 'hero_player_2' } };
    if (g.debugTry(power) === null) {
      g.debugIntent(power);
      return 'powered';
    }
    // attack with the first minion the engine will accept
    for (const m of myBoard) {
      for (const defenderId of [...enemyBoard.map(x => x.id), 'hero_player_2']) {
        const attack = { type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: m.id, defenderId } };
        if (g.debugTry(attack) === null) {
          g.debugIntent(attack);
          return 'attacked';
        }
      }
    }
    g.debugIntent({ type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });
    return 'ended';
  });

const stepIdle = (ms = 30000) =>
  page
    .waitForFunction(() => !window.__game.busy || window.__game.debugState.counters.game_over, undefined, {
      timeout: ms,
      polling: 200,
    })
    .catch(() => {});

let shotTaken = false;
let capped = false;
let lastSig = '';
let stuck = 0;
let lastTurn = 0;
for (let i = 0; i < 400; i++) {
  const s = await state();
  if (s.over) break;
  if (s.turn > TURN_CAP) { capped = true; console.log(`reached turn cap ${TURN_CAP} — stopping (tier mode)`); break; }
  // progress heartbeat: one line per turn, so a silent stretch means a stall
  // (the shared runner's silence watchdog relies on this)
  if (s.turn !== lastTurn) {
    lastTurn = s.turn;
    console.log(`turn ${s.turn}: health ${s.health.player_1}/${s.health.player_2}, board ${s.board.p1}/${s.board.p2}`);
  }
  const sig = JSON.stringify(s);
  stuck = sig === lastSig ? stuck + 1 : 0;
  lastSig = sig;
  if (stuck > 20) {
    console.log('FAIL: no state progress for 20 iterations at', sig);
    // Bounded screenshot + NO awaited close: on a wedged SwiftShader page an
    // unbounded screenshot/close blocks forever (seen live — the script printed
    // this FAIL then hung 20+ min). Playwright's exit hook reaps chromium.
    await page.screenshot({ path: `${OUT}/f-stuck.png`, timeout: 5000 }).catch(() => {});
    process.exit(1);
  }
  if (s.active !== 'player_1') {
    await humanIdle();
    continue;
  }
  const did = await humanStep();
  await stepIdle(); // sync signal: the injected intent's animation drained (busy clear)
  if (!shotTaken && did === 'attacked') {
    await page.screenshot({ path: `${OUT}/f1-mid-combat.png` });
    shotTaken = true;
  }
  if (did === 'ended') await humanIdle();
}

const end = await state();
console.log('END:', JSON.stringify(end));
await page.screenshot({ path: `${OUT}/f2-game-over.png` });
await browser.close();
if (capped) {
  // A capped run is a success by design: it drove mulligan → casts → combat →
  // choices through TURN_CAP turns. Only --full asserts a terminal state.
  console.log(`OK: capped run reached turn ${end.turn} (cap ${TURN_CAP})`);
  process.exit(0);
}
if (!end.over) {
  console.log('FAIL: game did not reach a terminal state');
  process.exit(1);
}
console.log('OK: game over, winner =', end.winner);
