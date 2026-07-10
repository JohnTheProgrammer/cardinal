---
name: project-goals-purity
description: The card-game-engine's north star (flexible rules-enforcement engine) and why functional purity/determinism is a load-bearing constraint
metadata:
  type: project
---

The goal for card-game-engine is a **flexible card game rules enforcement engine**. When weighing designs, the user prioritizes what gets closer to that goal "in the most stable and sustainable way possible" — favor composable primitives in the engine core and push game-specific semantics into the DSL layer (`src/dsls/`, with shared helpers in `dsls/shared.ts`).

**Purity/determinism is an explicit, load-bearing value**, not incidental. The engine is a pure command-sourcing reducer; state transitions are immutable and deep-frozen. Determinism lives in the state tree via `state.seed` + `state.nonce`. This is what makes MCTS rollouts, replay, and time-travel/undo sound — so a design that "mutates state or contains hidden internal state" (e.g. the removed `RngProvider`) is rejected on principle.

**Why:** the user confirmed purity gives real value here and should be kept unless a change clearly serves the flexibility goal better.
**How to apply:** prefer pure, serializable, composable engine primitives; deliver post-hoc values through the action queue (see [[rng-design]]) rather than registers or providers; keep selection/strategy logic in the DSL.

**DSL sequencing (2026-07-02, user's explicit strategy):** the north star is "take a *description* of rules/cards and enforce it," but today "DSL" deliberately means *TypeScript against the engine API* — the user is intentionally staying far away from a JSON/declarative rules format because premature schema would freeze opinions the engine hasn't earned yet (it would encode game #1's silhouette). The declarative layer should *precipitate* where patterns stabilize (card defs are already ~JSON-able; gameActions are pure code — that gradient is the natural frontier), via a **promotion process**: a shape earns a schema entry after recurring across ≥2 games. Do NOT propose building a description language early.
**How to apply:** guard the one invariant that keeps the future DSL cheap — **data references behavior by key, never by closure** (Effect.key → registry, no-function hydration). Reject API additions that store callbacks in state, capture ambient state in closures held by data, or rely on object identity that can't round-trip JSON. The future description language must be a thin compiler frontend lowering onto the API (the API stays the semantic ground truth), never a second semantics. Written up in docs/spec.md "A note on 'DSL'".
