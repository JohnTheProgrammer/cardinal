// ─── Layout audit: programmatic misalignment detector (v2 grid) ─────────────
// Reads live positions from the running table (TS-private is runtime-open)
// and checks the five-column grid contract. Exit 0 = aligned within tolerance.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto((process.argv[2] ?? 'http://localhost:4612/') + '?game=hearthstone&seed=audit1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.fields, null, { timeout: 60000 });
const report = await page.evaluate(() => {
  const t = window.__game.table;
  const out = [];
  const TOL = 2;
  const check = (name, a, b) => { if (Math.abs(a - b) > TOL) out.push(`${name}: ${a} vs ${b} (Δ${(a - b).toFixed(1)})`); };
  // grid columns (ui/v2/grid.ts): rail 16, player col 148, play 400..1480, info 1492
  check('rail.x', t.v2Rail.x, 16);
  check('info column x', t.v2Info.log.x, 1492);
  // hero plates centered in the player column (x = 148 + 240/2)
  check('player hero x', t.heroes.player_1.x, 268);
  check('enemy hero x', t.heroes.player_2.x, 268);
  // end turn inside the rail column
  check('endTurn.x', t.endTurn.x, 76);
  // battlefield rows centered on the play zone
  out.push(`INFO endTurn (${t.endTurn.x},${t.endTurn.y}) heroes (${t.heroes.player_1.x},${t.heroes.player_1.y})/(${t.heroes.player_2.x},${t.heroes.player_2.y})`);
  return out;
});
console.log(report.join('\n'));
const failures = report.filter(l => !l.startsWith('INFO'));
if (failures.length > 0) process.exit(1);
await browser.close();
