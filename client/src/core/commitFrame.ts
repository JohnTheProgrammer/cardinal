// ─── commitFrame: make a rebuilt UI clickable the instant it exists ──────────
//
// PixiJS v8's render-group transforms sync only during an actual RENDER. A
// freshly (re)built overlay subtree is therefore HIT-TEST-STALE until the next
// rendered frame: its buttons report identity worldTransforms, containsPoint
// misses them, and a click falls through to the modal backdrop — silently
// swallowed. On a healthy machine the window is ≤1 frame; on a slow first
// paint (SwiftShader in e2e compiles pipelines for SECONDS; a struggling real
// machine, a long frame) it is long enough for a real user's click to vanish.
// Root-caused in dogfood batch 6 A: the mulligan KEEP button intermittently
// dead — worldTransform (0,0) with correct local position; one synchronous
// render fixed the hit-test, updateTransform/getBounds did NOT.
//
// Call this at the END of any code path that (re)builds a MODAL/interactive
// surface the user will click next — an overlay shown, a picker opened, a
// browser popped, a drain settling into a human turn. One extra render per
// USER-VISIBLE TRANSITION is noise; correctness is not.
//
// NEVER call it per-update/per-step: under software rendering (SwiftShader
// e2e; weak machines) an unconditional per-step render forces thousands of
// frames the ticker would coalesce — measured blowing the browser tier's
// budget by ~25% before it was scoped to transitions (batch 6 checkpoint).

import type { Application } from 'pixi.js';

export function commitFrame(app: Application): void {
    app.renderer.render(app.stage);
}
