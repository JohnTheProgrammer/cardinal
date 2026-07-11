#!/usr/bin/env node
// ─── Browser e2e tier (shared runner) ────────────────────────────────────────
// Build ONCE, boot ONE `vite preview`, then run the browser e2e/*.mjs
// CONCURRENTLY (bounded pool) against that single server. The base URL is
// injected as argv[2] — the exact contract every script already honors when run
// standalone, so the scripts still run on their own (`node e2e/smoke.mjs`).
//
//   npm run test:e2e                 # full browser sweep (build once, one preview)
//   npm run test:e2e -- smoke        # only scripts whose name contains a token
//   SKIP_BUILD=1 npm run test:e2e    # reuse existing dist/ (fast iteration)
//   PORT=4699 npm run test:e2e       # override the preview port (default 4655)
//   E2E_CONCURRENCY=1 npm run test:e2e   # force sequential (default 4)
//
// PARALLELISM — each script already gets its OWN chromium (measured: a script
// runs real UI under SwiftShader while a fresh chromium costs ~1-2s, and a
// private browser guarantees clean per-script localStorage/state). The runner
// runs up to E2E_CONCURRENCY of them at once against the ONE shared preview; the
// silence watchdog and wall-clock ceiling are PER CHILD. Output is prefixed
// `tag |` per line so the interleaved streams stay readable. The costly shared
// resource — the build (~12s) — is what this runner shares. mp.mjs is skipped by
// default (needs the ws server on :4620); target it explicitly (`-- mp`).
//
// BUDGET (see client/CLAUDE.md) — the whole browser tier must finish within
// E2E_BUDGET_MS (default 240s = 4 min). Exceeding it is a RED result that names
// the slowest scripts, even if every script passed: new tests are designed TO
// budget (testmode pacing, sync-await not sleeps), never optimized later.
//
// STALL DETECTION — a shared runner must never let one script wedge the tier
// (seen live: a missed mulligan click left fullgame.mjs at 0% CPU for 20+ min).
//   1. SILENCE WATCHDOG (primary): no stdout/stderr for STALL_MS (default 180s
//      — calibrated empirically: healthy SwiftShader scripts show silent
//      stretches past 90s between prints (smoke.mjs T4→T5, mtg.mjs M4→M5), so
//      45s/90s false-flagged passing scripts; per-script override below) →
//      kill the process tree, record STALLED with the last output lines as the
//      stall location. A script with legitimately longer quiet stretches gets
//      a cheap progress print instead of a wider window (fullgame.mjs prints
//      per turn + idle heartbeats).
//   2. WALL-CLOCK CEILING (backstop): default 5 min (E2E_TIMEOUT_MS), per-script
//      override — kills scripts that chatter forever. Recorded as TIMEOUT.
// Either way the runner ALWAYS proceeds to the next script.
import { readdirSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const PORT = process.env.PORT ?? '4655';
const URL = `http://localhost:${PORT}/`;
const INFRA = new Set(['mp.mjs']);                    // needs the ws server on :4620
const DEFAULT_TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_MS ?? 300_000);
// Per-script wall-clock ceilings. These are for scripts that are SLOW UNDER
// CONTENTION but liveness-clear (per-turn prints / heartbeats — the silence
// watchdog still catches real hangs long before these fire). Killing a script
// at turn 14/15 because 4 SwiftShader chromiums share 8 cores proves nothing;
// the ceiling is a runaway backstop, not a performance target.
const TIMEOUT_MS = {
  'fullgame.mjs': 360_000,       // ~57s standalone; measured 295.8s green under 4-way contention (2026-07-10)
  'mtg-cube-smoke.mjs': 480_000, // TURN_LIMIT 10 since batch 6 (was grazing this ceiling at 14: 449-481s measured); expect ~320-350s under contention — the ceiling is again a backstop, not a target
};
const DEFAULT_STALL_MS = Number(process.env.E2E_STALL_MS ?? 180_000);
const STALL_MS = {};                                   // per-script silence override
const CONCURRENCY = Math.max(1, Number(process.env.E2E_CONCURRENCY ?? 4));
// Whole-tier wall-clock budget: a HANG-CLARITY BACKSTOP, not an efficiency
// target (user call, 2026-07-10). The full sweep is a CHECKPOINT gate (see
// client/CLAUDE.md — at most once per task; per-change runs use the filter),
// measured 612s all-green at concurrency 4 on 8 cores (2026-07-10). Real hang
// detection is the per-script silence watchdog + liveness prints, which are
// machine-speed independent; this number only exists so a runaway tier is
// unmistakable. Concurrency stays 4: a measured c6 run thrashed (+50-60% per
// script, false stalls) — 8 cores cannot feed 6 SwiftShader chromiums.
const BUDGET_MS = Number(process.env.E2E_BUDGET_MS ?? 720_000); // whole-tier ceiling (12 min; measured green 612s + variance headroom)
const RUNNERS = new Set(['run-browser.mjs', 'run-headless.mjs']);
const isRunner = f => f.startsWith('_') || RUNNERS.has(f);

const filters = process.argv.slice(2);
let scripts = readdirSync(here).filter(f => f.endsWith('.mjs') && !isRunner(f)).sort();
if (filters.length) scripts = scripts.filter(f => filters.some(a => f.includes(a))); // explicit filter can target INFRA
else scripts = scripts.filter(f => !INFRA.has(f));                                   // default sweep skips infra
if (!scripts.length) { console.error('no browser scripts match', filters); process.exit(1); }

// 1. build once
if (!process.env.SKIP_BUILD) {
  console.log('building once (vite build)…');
  const b = spawnSync('npx', ['vite', 'build', '--logLevel', 'error'], { cwd: root, stdio: 'inherit' });
  if (b.status !== 0) { console.error('build failed'); process.exit(1); }
}

// 2. boot one preview
console.log(`booting one vite preview on :${PORT}…`);
const preview = spawn('npx', ['vite', 'preview', '--port', PORT, '--strictPort'], { cwd: root, stdio: 'ignore' });
let cleaned = false;
const cleanup = () => { if (cleaned) return; cleaned = true; try { preview.kill('SIGKILL'); } catch { /* */ } };
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(130); });

const waitServe = async () => {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(URL); if (r.ok) return true; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200));
  }
  return false;
};
if (!await waitServe()) { console.error('preview never came up'); cleanup(); process.exit(1); }

// 3. run the scripts against the one shared server, up to CONCURRENCY at once
const TAIL = 5; // lines of last output kept as the stall/timeout location
const TAGW = Math.min(22, Math.max(...scripts.map(f => f.replace(/\.mjs$/, '').length)));
const runOne = (f) => new Promise(res => {
  const t0 = Date.now();
  const ceiling = TIMEOUT_MS[f] ?? DEFAULT_TIMEOUT_MS;
  const stallMs = STALL_MS[f] ?? DEFAULT_STALL_MS;
  const tag = f.replace(/\.mjs$/, '').padEnd(TAGW).slice(0, TAGW);
  // detached → own process group, so kills also reap the script's chromium.
  const p = spawn('node', [join(here, f), URL], { cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const killTree = () => { try { process.kill(-p.pid, 'SIGKILL'); } catch { try { p.kill('SIGKILL'); } catch { /* */ } } };

  let lastOut = Date.now();
  let partial = '';
  const tail = [];
  const onData = (d) => {
    lastOut = Date.now();
    // Prefix each COMPLETE line with the script tag so parallel streams stay
    // readable; hold a trailing partial line until its newline arrives.
    partial += d.toString();
    const lines = partial.split('\n');
    partial = lines.pop() ?? '';
    for (const line of lines) {
      process.stdout.write(`${tag} | ${line}\n`);
      if (line.trim()) { tail.push(line); if (tail.length > TAIL) tail.shift(); }
    }
  };
  p.stdout.on('data', onData);
  p.stderr.on('data', onData);

  let verdict = null; // 'STALLED' | 'TIMEOUT' | null
  const watchdog = setInterval(() => {
    const now = Date.now();
    if (now - lastOut > stallMs) {
      verdict = 'STALLED';
      console.error(`\nSTALLED: ${f} — no output for ${Math.round((now - lastOut) / 1000)}s; killing it and moving on`);
      clearInterval(watchdog); killTree();
    } else if (now - t0 > ceiling) {
      verdict = 'TIMEOUT';
      console.error(`\nTIMEOUT: ${f} exceeded ${ceiling / 1000}s wall clock; killing it and moving on`);
      clearInterval(watchdog); killTree();
    }
  }, 2000);

  p.on('close', code => {
    clearInterval(watchdog);
    if (partial.trim()) process.stdout.write(`${tag} | ${partial}\n`); // flush trailing partial line
    res({ f, code, ms: Date.now() - t0, verdict, tail: [...tail] });
  });
});

// bounded-concurrency pool over the shared server; results keep script order
const tierStart = Date.now();
console.log(`running ${scripts.length} script(s), up to ${CONCURRENCY} at once…`);
const results = new Array(scripts.length);
let next = 0;
const worker = async () => {
  while (next < scripts.length) {
    const i = next++;
    results[i] = await runOne(scripts[i]);
  }
};
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, scripts.length) }, worker));
const tierMs = Date.now() - tierStart;
cleanup();

let failed = 0;
console.log('\n──── browser e2e summary ────');
for (const r of results) {
  const ok = r.code === 0 && !r.verdict;
  if (!ok) failed++;
  const tag = ok ? 'PASS' : (r.verdict ?? 'FAIL');
  console.log(`${tag.padEnd(8)} ${r.f.padEnd(26)} ${(r.ms / 1000).toFixed(1)}s`);
  if (r.verdict) console.log(`         last output before ${r.verdict.toLowerCase()}:\n` + r.tail.map(l => '           ' + l).join('\n'));
}
console.log(`${results.length - failed}/${results.length} passed in ${(tierMs / 1000).toFixed(1)}s (concurrency ${CONCURRENCY})`);

// BUDGET GATE — the tier must fit E2E_BUDGET_MS. Over budget is RED even if
// every script passed; name the slowest scripts so the fix is obvious.
const overBudget = tierMs > BUDGET_MS;
if (overBudget) {
  const slowest = [...results].sort((a, b) => b.ms - a.ms).slice(0, 3)
    .map(r => `${r.f} ${(r.ms / 1000).toFixed(1)}s`).join(', ');
  console.log(`RED: browser tier took ${(tierMs / 1000).toFixed(1)}s > ${(BUDGET_MS / 1000).toFixed(0)}s budget. Slowest: ${slowest}`);
  console.log('     Design new tests TO budget (testmode pacing, sync-await not sleeps) — do not raise the budget to fit a slow test.');
}
process.exit(failed || overBudget ? 1 : 0);
