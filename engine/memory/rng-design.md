---
name: rng-design
description: How randomness works in the engine — GENERATE_RANDOM engine action with continuation-passing, no provider
metadata:
  type: project
---

Randomness is a pure **engine action** `GENERATE_RANDOM` (in `engineActionRegistry`, `src/engine/engine.ts`), not a provider. The old stateful `RngProvider` threaded into hooks was removed on 2026-07-01 because it injected hidden state into pure functions (see [[project-goals-purity]]).

**The engine never manufactures entropy.** `createGameState(dsl, seed, numPlayers?, decks?)` takes `seed` as a **required** param (reordered to 2nd on 2026-07-01; `Game` constructor matches: `(dsl, seed, numPlayers?, decks?)`). There is no `Math.random()` fallback anywhere in the engine — the caller supplies entropy (`crypto.randomUUID()`, a server seed, or a fixed seed for tests/replay). The seed is persisted on state so the game is fully replayable from `seed` + the action log. Making it required also keeps every test deterministic (no per-test flakiness from an auto-minted seed).

Design: each draw is a pure function of `state.seed` + `state.nonce` via `drawRandom(seed, nonce, spec)`; each draw advances the nonce by one. A DSL action enqueues `GENERATE_RANDOM` with `{ spec, count?, then }`; the engine rolls, advances nonce, and enqueues each `then` follow-up action with the value injected at payload key `_random` (`RANDOM_RESULT_KEY`). The follow-up is a normal DSL action so it can branch on the value — "continuation passing". Value flows through the queue/delta only; nothing random is persisted in state.

Modes: `float` → [0,1); `int` → [min,max] inclusive; optional `count` → `number[]` of independent draws. There is **no `pick`/`shuffle` engine mode** by deliberate decision — index selection, with/without-replacement, weighting, shuffles are DSL-layer helpers built on the `int` primitive. Documented in `docs/spec.md` §4.3; tested in `src/rng.test.ts`.

**Setup-time randomness:** `onSetup` builds state directly (no action queue) so it can't use `GENERATE_RANDOM`. For it, `src/engine/engine.ts` exports pure helpers `drawRandomDuringSetup(seed, nonce, spec) → { value, nonce }` and `shuffle(seed, nonce, array) → { shuffled, nonce }` (Fisher–Yates, one draw per swap, input not mutated). The seed stays constant; only the nonce advances. The DSL must persist the returned nonce on the state it returns (e.g. `return { ...state, nonce }`) so setup draws don't collide with the game's first `GENERATE_RANDOM`. `onSetup` remaining state→state is the one accepted non-action bootstrapping exception to the pure-action model.
