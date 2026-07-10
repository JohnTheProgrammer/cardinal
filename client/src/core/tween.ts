// ─── Minimal promise-based tween engine on the Pixi ticker ───────────────────

import type { Ticker } from 'pixi.js';

export type Ease = (t: number) => number;

const quadOutFn: Ease = t => t * (2 - t);

export const easings: Record<
  'linear' | 'quadIn' | 'quadOut' | 'quadInOut' | 'cubicOut' | 'cubicIn' | 'backOut' | 'backIn' | 'elasticOut' | 'bounceLite',
  Ease
> = {
  linear: (t: number) => t,
  quadIn: (t: number) => t * t,
  quadOut: quadOutFn,
  quadInOut: (t: number) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  cubicOut: (t: number) => 1 + --t * t * t,
  cubicIn: (t: number) => t * t * t,
  backOut: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  backIn: (t: number) => {
    const c1 = 1.70158;
    return (c1 + 1) * t * t * t - c1 * t * t;
  },
  elasticOut: (t: number) => {
    if (t === 0 || t === 1) return t;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  },
  bounceLite: (t: number) => {
    // overshoot to 1.08 and settle
    return t < 0.7 ? quadOutFn(t / 0.7) * 1.08 : 1.08 - 0.08 * quadOutFn((t - 0.7) / 0.3);
  },
};

interface ActiveTween {
  elapsed: number;
  delay: number;
  duration: number;
  ease: Ease;
  update: (t: number) => void;
  resolve: () => void;
  cancelled: boolean;
  /** Owner tag for interruption (killTweensOf). */
  owner?: unknown;
  props?: Set<string>;
}

const active: ActiveTween[] = [];
let ticking = false;

let speed = 1;

/** Global animation speed multiplier (e.g. 6 = 6× faster). */
export function setTweenSpeed(k: number): void {
  speed = Math.max(0.1, k);
}

// ─── Zero-animation test mode (?testmode=1) ──────────────────────────────────
// Collapses every tween AND every `wait(ms)` to instant: `animate` snaps the
// target to its final value synchronously and resolves, so an awaited chain of
// tweens/pauses costs microtasks, not ticker frames (under SwiftShader a single
// frame can be 200-300ms — the whole point of the flag is to stop paying that).
// `Table.sync(view)` is authoritative, so skipping the in-between frames never
// changes the board the tests assert on. Non-tween pacing (setTimeout-based
// auto-pass / pump beats) reads `isZeroAnim()` and collapses to 0 too.
let zeroAnim = false;
/** Turn zero-animation test mode on/off (see the block comment above). */
export function setZeroAnim(on: boolean): void {
  zeroAnim = on;
}
/** True when zero-animation test mode is active — non-tween delays honor it. */
export function isZeroAnim(): boolean {
  return zeroAnim;
}

export function initTweens(ticker: Ticker): void {
  if (ticking) return;
  ticking = true;
  ticker.add(t => {
    const dt = t.deltaMS * speed;
    for (let i = active.length - 1; i >= 0; i--) {
      const tw = active[i];
      if (tw.cancelled) {
        active.splice(i, 1);
        tw.resolve(); // superseded, not abandoned — awaiting code must proceed
        continue;
      }
      tw.elapsed += dt;
      const local = tw.elapsed - tw.delay;
      if (local < 0) continue;
      const p = Math.min(1, tw.duration <= 0 ? 1 : local / tw.duration);
      try {
        tw.update(tw.ease(p));
      } catch {
        // a dead display object mid-tween must not stall the whole system
        active.splice(i, 1);
        tw.resolve();
        continue;
      }
      if (p >= 1) {
        active.splice(i, 1);
        tw.resolve();
      }
    }
  });
}

export interface AnimateOpts {
  duration: number;
  ease?: Ease;
  delay?: number;
  owner?: unknown;
  props?: string[];
}

/** Drive a callback from 0→1 over `duration` ms. */
export function animate(opts: AnimateOpts, update: (t: number) => void): Promise<void> {
  if (zeroAnim) {
    // Snap to the end state now and resolve — no ticker frames. Guarded like
    // the ticker path so a dead display object mid-collapse can't throw.
    try { update((opts.ease ?? easings.quadOut)(1)); } catch { /* dead object */ }
    return Promise.resolve();
  }
  return new Promise(resolve => {
    active.push({
      elapsed: 0,
      delay: opts.delay ?? 0,
      duration: opts.duration,
      ease: opts.ease ?? easings.quadOut,
      update,
      resolve,
      cancelled: false,
      owner: opts.owner,
      props: opts.props ? new Set(opts.props) : undefined,
    });
  });
}

/** Tween numeric properties of an object (position, alpha, scale members, …). */
export function animateProps(
  obj: object,
  to: Record<string, number>,
  opts: Omit<AnimateOpts, 'props'>
): Promise<void> {
  const keys = Object.keys(to);
  // interrupt earlier tweens on the same object touching the same props
  for (const tw of active) {
    if (tw.owner === obj && tw.props && keys.some(k => tw.props!.has(k))) tw.cancelled = true;
  }
  const rec = obj as Record<string, number>;
  const from: Record<string, number> = {};
  for (const k of keys) from[k] = rec[k];
  return animate({ ...opts, owner: obj, props: keys }, t => {
    for (const k of keys) rec[k] = from[k] + (to[k] - from[k]) * t;
  });
}

export function killTweensOf(owner: unknown): void {
  for (const tw of active) if (tw.owner === owner) tw.cancelled = true;
}

// Zero-anim `wait` must still YIELD. `animate`'s zero path resolves as a
// MICROTASK, so a pump loop pacing itself with `await wait(...)` (e.g. the MTG
// bot-step pump) never returns to the event loop while the host keeps queuing
// steps — the page hard-locks for seconds-to-minutes (render frozen, evaluate
// unanswerable), which is exactly the "silent stall" the e2e watchdog kills.
// A MessageChannel post is a zero-delay MACROTASK (no setTimeout(0) 4ms clamp):
// same speed, but every awaited wait lets the event loop breathe. Tweens keep
// the microtask fast path — only `wait`, the pacing primitive, yields.
// Yielding EVERY wait would also invite a rAF frame per pump step — and under
// SwiftShader a frame is a full software rasterize, so an every-step yield made
// bot stretches raster-bound (tier went 441s→536s). Time-gate it: stay on the
// microtask fast path while the last real yield was <24ms ago. The page is
// never unresponsive longer than ~24ms + one frame, and stretches only pay the
// fps-capped frames they'd pay anyway.
const YIELD_EVERY_MS = 24;
let lastYield = 0;
let yieldPort: MessagePort | null = null;
const yieldWaiters: Array<() => void> = [];
function macroYield(): Promise<void> {
  const now = performance.now();
  if (now - lastYield < YIELD_EVERY_MS) return Promise.resolve();
  lastYield = now;
  if (!yieldPort) {
    const mc = new MessageChannel();
    mc.port1.onmessage = () => { for (const r of yieldWaiters.splice(0)) r(); };
    yieldPort = mc.port2;
  }
  return new Promise(res => { yieldWaiters.push(res); yieldPort!.postMessage(0); });
}

export function wait(ms: number): Promise<void> {
  if (zeroAnim) return macroYield();
  return animate({ duration: ms, ease: easings.linear }, () => {});
}
