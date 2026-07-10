// ─── e2e: debug scenario injection + telemetry ───────────────────────────────
// Saves a scenario to localStorage, boots ?game=hearthstone&scenario=…, and
// checks: staged hand/board/mana are live, mulligan skipped, an intent plays
// through, the DebugLog recorded it, and debugDump() emits the bundle.

import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = (m) => { console.log('FAIL:', m); process.exit(1); };

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-hammer-lab', JSON.stringify({
    fields: {
      hand: { player_1: ['hammer_of_wrath', 'hammer_of_wrath'] },
      battlefield: { player_2: [{ entityId: 'river_crocolisk', counters: { damageTaken: 0, summoningSickness: false, attacksThisTurn: 0 } }] },
    },
    counters: { mana: { player_1: 10 }, max_mana: { player_1: 10 } },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=hearthstone&scenario=hammer-lab&seed=lab1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.fields && !window.__game.busy, null, { timeout: 60000 });

const staged = await page.evaluate(() => {
  const s = window.__game.debugState;
  return {
    hand: (s.fields.hand.player_1 || []).map(c => c.entityId),
    enemyBoard: (s.fields.battlefield.player_2 || []).map(c => c.entityId),
    mana: s.counters.mana.player_1,
    choices: s.fields.pending_choices.length,
    phase: s.turnState.phaseId,
  };
});
console.log('STAGED:', JSON.stringify(staged));
// The staged hand + the normal start-of-turn draw (settle starts the clock).
if (staged.hand.filter(e => e === 'hammer_of_wrath').length !== 2) fail('hand not staged');
if (staged.enemyBoard.join() !== 'river_crocolisk') fail('board not staged');
if (staged.mana !== 10) fail('mana not staged');
if (staged.choices !== 0) fail('mulligan not skipped');

// Play a staged hammer at the staged croc via the normal intent path.
const played = await page.evaluate(() => {
  const g = window.__game;
  const s = g.debugState;
  const hammer = s.fields.hand.player_1[0];
  const croc = s.fields.battlefield.player_2[0];
  g.debugIntent({ type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: hammer.id, targetId: croc.id } });
  return { hammer: hammer.id, croc: croc.id };
});
await page.waitForFunction(() => !window.__game.busy && window.__game.debugState.fields.battlefield.player_2.length === 0, null, { timeout: 30000 });

const forensics = await page.evaluate((ids) => {
  const g = window.__game;
  const history = g.debugHistory;
  const dump = g.debugDump();
  const parsed = JSON.parse(dump);
  return {
    intentLogged: history.some(e => e.kind === 'intent' && e.data?.payload?.cardId === ids.hammer),
    updatesLogged: history.filter(e => e.kind === 'update').length,
    dumpHasSeed: parsed.seed === 'lab1',
    dumpHasScenario: !!parsed.scenario,
    dumpBytes: dump.length,
  };
}, played);
console.log('FORENSICS:', JSON.stringify(forensics));
if (!forensics.intentLogged) fail('intent missing from debugHistory');
if (forensics.updatesLogged < 1) fail('no updates in debugHistory');
if (!forensics.dumpHasSeed || !forensics.dumpHasScenario) fail('debugDump missing header');

console.log('OK: scenario injection + telemetry (staged state live, croc died to a staged hammer, dump has seed+scenario+log)');
await browser.close();
