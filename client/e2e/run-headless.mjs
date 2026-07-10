#!/usr/bin/env node
// ─── Headless e2e tier ───────────────────────────────────────────────────────
// Runs every e2e/*.ts script (LocalMatchSession in-process proofs + the pure
// coverage guards) in PARALLEL via tsx. NO browser, NO build, NO server — this
// is the tier agents run on EVERY change (see client/CLAUDE.md).
//
//   npm run test:headless                 # all headless scripts
//   npm run test:headless -- combat mtg   # only names containing a token
//
// net-disconnect.test.ts + net-takeback.test.ts are EXCLUDED: they need the ws
// socket server on :4620 (run via the server harness with URL/SERVER_PID set).
// Run it via the server harness, not this tier.
//
// STALL DETECTION — no one should sit wondering whether a test is slow or
// stuck. Each child gets (1) a SILENCE WATCHDOG: no output for STALL_MS
// (default 45s — these scripts finish in seconds) → killed, recorded STALLED
// with its last output lines; (2) a WALL-CLOCK CEILING (default 120s,
// HEADLESS_TIMEOUT_MS) → killed, recorded TIMEOUT. The tier always finishes.
import { readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const INFRA = new Set(['net-disconnect.test.ts', 'net-takeback.test.ts']); // need the ws server on :4620
const DEFAULT_STALL_MS = Number(process.env.HEADLESS_STALL_MS ?? 45_000);
const DEFAULT_TIMEOUT_MS = Number(process.env.HEADLESS_TIMEOUT_MS ?? 120_000);
const BUDGET_MS = Number(process.env.HEADLESS_BUDGET_MS ?? 30_000); // whole-tier wall-clock budget

const filters = process.argv.slice(2);
let files = readdirSync(here).filter(f => f.endsWith('.ts') && !INFRA.has(f)).sort();
if (filters.length) files = files.filter(f => filters.some(a => f.includes(a)));
if (!files.length) { console.error('no headless scripts match', filters); process.exit(1); }

const TAIL = 8;
const run = (f) => new Promise(res => {
  const t0 = Date.now();
  const p = spawn('npx', ['tsx', join(here, f)], { cwd: root, detached: true });
  const killTree = () => { try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch { /* */ } } };
  let out = '';
  let lastOut = Date.now();
  const onData = d => { lastOut = Date.now(); out += d; };
  p.stdout.on('data', onData);
  p.stderr.on('data', onData);
  let verdict = null; // 'STALLED' | 'TIMEOUT' | null
  const watchdog = setInterval(() => {
    const now = Date.now();
    if (now - lastOut > DEFAULT_STALL_MS) { verdict = 'STALLED'; clearInterval(watchdog); killTree(); }
    else if (now - t0 > DEFAULT_TIMEOUT_MS) { verdict = 'TIMEOUT'; clearInterval(watchdog); killTree(); }
  }, 2000);
  p.on('close', code => { clearInterval(watchdog); res({ f, code, ms: Date.now() - t0, out, verdict }); });
});

const t0 = Date.now();
const results = (await Promise.all(files.map(run))).sort((a, b) => a.f.localeCompare(b.f));
let failed = 0;
for (const r of results) {
  const ok = r.code === 0 && !r.verdict;
  if (!ok) failed++;
  const tag = ok ? 'PASS' : (r.verdict ?? 'FAIL');
  console.log(`${tag.padEnd(8)} ${r.f.padEnd(34)} ${(r.ms / 1000).toFixed(1)}s`);
  if (!ok) {
    const label = r.verdict ? `last output before ${r.verdict.toLowerCase()}` : 'last output';
    console.log(`         ${label}:\n` + r.out.split('\n').filter(Boolean).slice(-TAIL).map(l => '           ' + l).join('\n'));
  }
}
const tierMs = Date.now() - t0;
console.log(`\n${results.length - failed}/${results.length} passed in ${(tierMs / 1000).toFixed(1)}s (headless tier, parallel)`);

// BUDGET GATE — headless must fit HEADLESS_BUDGET_MS. Over budget is RED even
// if every script passed; name the slowest so the fix is obvious.
const overBudget = tierMs > BUDGET_MS;
if (overBudget) {
  const slowest = [...results].sort((a, b) => b.ms - a.ms).slice(0, 3)
    .map(r => `${r.f} ${(r.ms / 1000).toFixed(1)}s`).join(', ');
  console.log(`RED: headless tier took ${(tierMs / 1000).toFixed(1)}s > ${(BUDGET_MS / 1000).toFixed(0)}s budget. Slowest: ${slowest}`);
  console.log('     Design new tests TO budget — do not raise the budget to fit a slow test.');
}
process.exit(failed || overBudget ? 1 : 0);
