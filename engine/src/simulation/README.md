# engine/src/simulation — internal test drivers, NOT the product bot surface

Re-scoped 2026-07-11 (bots-workspace migration): hosts (browser client,
server) import their opponents from **`@cardinal/bots`** and only from there.
What remains here exists because the ENGINE'S OWN test suite drives it:

- `simulate.ts` — the monolithic HS full-game driver; the HS goldens lock its
  trajectory (never repurpose it as a playing bot).
- `greedy.ts` / `mtg-greedy.ts` — stepwise self-play drivers for the
  enumeration/soundness/session suites. `@cardinal/bots` RE-EXPORTS them as
  the baseline/default policies (one file, two roles, one product-facing
  name) — moving them out would hand the engine's tests a dependency on a
  package that depends on the engine.
- `seat-fuzzer.ts` — the seat-blind conformance driver (src/conformance owns
  its campaign layer).

Adding a NEW playing policy? It goes in `bots/src/`, never here.
