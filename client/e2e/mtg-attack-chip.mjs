// ─── e2e: per-attacker target chip is CLICKABLE (dogfood batch 12) ──────────
// Regression pin for the twice-reported "orange pips above their head aren't
// clickable": the chip sits ABOVE the permanent's face, and Pixi v8 prunes
// hit-testing for the whole subtree outside a container's hitArea — the
// sprite's hitArea ended 6px above the card, so the visible pill never
// received pointer events (batch 11's pointerdown fix couldn't fire at all).
// This drives the REAL pointer path: stage an attacker with a genuine mouse
// click, click the pill, and assert the aim cycles Player → planeswalker →
// Player, then CONFIRM and assert the engine stamped the objective.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const fail = m => { console.log('FAIL:', m); process.exit(1); };
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => {
  localStorage.setItem('cgc-scenario-atkchip', JSON.stringify({
    fields: {
      battlefield: {
        player_1: [{ id: 'bear1', entityId: 'grizzly_bears', counters: { tapped: false, summoningSickness: false, damage: 0 } }],
        player_2: [{ id: 'gid', entityId: 'gideon_battle_forged', counters: { loyalty: 4, activations_loyalty: 0 } }],
      },
    },
  }));
});
await page.goto((process.argv[2] ?? 'http://localhost:4611/') + '?game=mtg&scenario=atkchip&seed=ac1&testmode=1');
await page.waitForFunction(() => window.__game?.debugState?.turnState.phaseId === 'main1', null, { timeout: 60000 });
await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});

// Pass priority (the rail button) until the declare-attackers window opens.
for (let i = 0; i < 12; i++) {
  const phase = await page.evaluate(() => window.__game.debugState.turnState.phaseId);
  const pending = await page.evaluate(() =>
    (window.__game.debugState.fields.pending_choices ?? []).some(c => c.entityId === 'declare_attackers'));
  if (phase === 'combat_attackers' && pending) break;
  await page.mouse.click(76, 500); // pass slot
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 8000 }).catch(() => {});
}
const phase = await page.evaluate(() => window.__game.debugState.turnState.phaseId);
if (phase !== 'combat_attackers') fail(`never reached combat_attackers (at ${phase})`);

// REAL click: stage the bear as an attacker.
const bearAt = await page.evaluate(() => {
  const b = window.__game.table.permSprites.get('bear1').getBounds();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
});
await page.mouse.click(bearAt.x, bearAt.y);
await page.waitForFunction(() => {
  const sp = window.__game.table.permSprites.get('bear1');
  return sp && sp.targetChip && sp.targetChip.visible;
}, null, { timeout: 5000 }).catch(() => fail('target chip never appeared after staging the attacker'));
// The staged card TWEENS (zIndex lift / re-layout) — wait for the pill's
// bounds to hold still across frames, or the click lands where it WAS
// (sync-await, not a sleep).
await page.waitForFunction(() => {
  const chip = window.__game.table.permSprites.get('bear1')?.targetChip;
  if (!chip?.visible) return false;
  const b = chip.getBounds();
  const key = `${Math.round(b.x)},${Math.round(b.y)}`;
  if (window.__chipStable === key) return true;
  window.__chipStable = key;
  return false;
}, null, { timeout: 5000, polling: 120 }).catch(() => fail('chip bounds never settled'));

// REAL click on the PILL itself (the regression): aim cycles Player → Gideon.
// The pill RESIZES with its label after each cycle — re-sample its bounds
// before every click.
const clickChip = async () => {
  const at = await page.evaluate(() => {
    const b = window.__game.table.permSprites.get('bear1').targetChip.getBounds();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.mouse.click(at.x, at.y);
  await page.waitForFunction(() => !window.__game.busy, null, { timeout: 5000 }).catch(() => {});
};
await clickChip();
const aimed = await page.evaluate(() => window.__game.table.attackerTargets.get('bear1') ?? null);
if (aimed !== 'gid') fail(`chip click did not aim at the planeswalker (attackerTargets: ${aimed})`);
// And the pill still stages the attacker (the chip click must NOT unstage).
const stillStaged = await page.evaluate(() => window.__game.table.selectedAttackers.has('bear1'));
if (!stillStaged) fail('chip click unstaged the attacker (propagation leak)');

// Second click cycles back to the defending player.
await clickChip();
const cycled = await page.evaluate(() => window.__game.table.attackerTargets.get('bear1') ?? null);
if (cycled !== null) fail(`second chip click should cycle back to Player (got ${cycled})`);

// Aim at Gideon again, CONFIRM, and assert the ENGINE stamped the objective.
await clickChip();
await page.mouse.click(76, 500); // combat confirm shares the pass slot
await page.waitForFunction(() => {
  const bf = window.__game.debugState.fields.battlefield.player_1 ?? [];
  return bf.some(c => c.id === 'bear1' && c.counters?.attacking);
}, null, { timeout: 8000 }).catch(() => fail('confirm did not declare the attack'));
const objective = await page.evaluate(() => {
  const bf = window.__game.debugState.fields.battlefield.player_1 ?? [];
  return bf.find(c => c.id === 'bear1')?.counters?.attackTarget ?? null;
});
if (objective !== 'gid') fail(`declared attack lost its planeswalker objective (attackTarget: ${objective})`);
console.log('PASS');
await browser.close();
process.exit(0);
