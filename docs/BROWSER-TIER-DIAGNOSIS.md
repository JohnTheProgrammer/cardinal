# Browser tier diagnosis — 2026-07-10

The browser trajectory tier was RED: 20/24, with 4 failures that reproduced
identically across a contended and an uncontended run. All four traced to ONE
root cause; fixing it exposed (and we fixed) two secondary issues it had been
masking. **Final state: 24/24 green in 612s** (concurrency 4, 8 cores) — the
tier is stabilized as a checkpoint gate with a 12-min backstop budget.

## Root cause: testmode event-loop starvation (class bug, client core)

Under `?testmode=1`, `wait(ms)` collapsed to an already-resolved promise — a
**microtask**. The MTG bot-step pump (`games/mtg/controller.ts` `pump()`) paces
itself with `await wait(...)` per step, so during any bot-driven stretch the
loop never returned to the browser's event loop: no rendering, no responses to
Playwright's `page.evaluate`, no observability at all. Probes measured the
freeze growing with board size (3s at turn 1 → 10s+ by turn 3 → minutes
mid-game).

How each script failed:
- `mtg-cube-smoke.mjs` — STALLED (180s silence watchdog). The page froze
  entirely; the script's heartbeat lines could not print because its
  `page.evaluate` never returned. Zero output → watchdog kill.
- `mtg-cast-dialog.mjs`, `mtg-interactions.mjs`, `mtg-polish.mjs` — FAIL. Same
  disease, milder dose: assertions raced a page frozen mid-pump and timed out.

**Fix** (`client/src/core/tween.ts`): testmode `wait()` now resolves via a
zero-delay **macrotask** (MessageChannel post — no setTimeout(0) 4ms clamp),
time-gated to at most one real yield per ~24ms so bot stretches don't pay a
software-rasterized frame per step. Tweens keep the microtask fast path; only
`wait`, the pacing primitive, yields. The page can now NEVER go unobservable —
this fixes the whole class, not the four scripts.

Verification: all four scripts pass standalone and in-tier; cube-smoke streams
per-turn liveness and plays its seeded game to game-over.

## Secondary findings the starvation had masked

1. **ui-fuzz sampling races** (`e2e/ui-fuzz.mjs`, test-side): with the page now
   yielding mid-pump, the fuzzer could observe "evaporating windows" — a
   momentary actable state consumed by the controller's own auto-pass between
   the fuzzer's poll and its next evaluate. Two false-violation modes fixed:
   a mid-pump/no-longer-must-act snapshot re-awaits instead of counting as a
   STALL, and drives re-find their chosen entry by identity (kind+type+label)
   instead of raw index, treating a vanished entry as the race (a REAL dead
   end persists into the next settled sample and still fails; host rejections
   still fail). Law strength unchanged.
2. **Render-cost accounting**: the frozen pump had been "fast" by accident —
   it starved rAF, so bot stretches never rendered. Honest rendering exposed
   SwiftShader rasterization as the tier's true cost. The testmode FPS cap now
   defaults to 4 (was 12; label-clicks read live scene-graph coordinates, so
   only screenshots see the ≤250ms staleness).

## Tier configuration decisions (measured, 8-core machine)

- **Concurrency stays 4.** A measured concurrency-6 run thrashed: +50-60% per
  script, a false STALL (mtg-saga silent 180s from pure CPU starvation), one
  flake FAIL. 8 cores cannot feed 6 SwiftShader chromiums.
- **Budget = 12min, a hang-clarity backstop, not an efficiency target** (user
  call, 2026-07-10; measured green 612s + variance headroom). Total work is
  ~2000 CPU-seconds; /4 workers ≈ 500s floor. Real hang detection is the
  per-script silence watchdog + liveness prints, which are machine-speed
  independent.
- **Per-script ceilings sized from measured green runs** for the liveness-clear
  full-game scripts: fullgame 360s (measured 295.8s), mtg-cube-smoke 480s
  (measured 397.6s). Both print per-turn progress; both had been getting killed
  at ~turn 14/15 and turn 6/7 respectively — nearly done, alive, just contended.
- **Full sweeps are checkpoint gates, at most once per task** (policy now in
  client/CLAUDE.md): diagnose failing scripts standalone against one preview;
  never re-sweep as a diagnostic loop.

## What was deliberately NOT done

- No test weakened: every assertion that failed was failing for an
  infrastructure reason, root-caused before touching anything; the ui-fuzz
  guards close sampling races while keeping real dead-ends/rejections fatal.
- No engine changes (frozen directory; none were needed — the entire fix set
  is client core + test scripts + runner config).
- No nightly-lane split: with the budget reframed as a backstop, no script is
  both slow AND unclear; every full-game script is liveness-clear.

## Honest classification

Today's four failures were **test-environment defects, not game bugs** — the
starvation exists only under testmode's zero-anim collapse (real play paces
`wait()` through the ticker). The Affordance-Completeness suite's game-bug
value was proven earlier (unreachable offers, missing target UI, ~25 rules
bugs from the oracle audit). Today's work made the instrument trustworthy:
a red run now means signal, not "investigate the harness."
