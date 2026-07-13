# Browser/e2e test ergonomics — improvement backlog (2026-07-13)

From the batch-12 attack-pip investigation (five throwaway forensic scripts
to find one hit-test bug). Architecture is sound (one-build runner, scenario
injection, testmode pacing, __game introspection, sync-await discipline);
these are the friction points, ranked:

1. **Shared prelude (`e2e/lib.mjs`)** — every test hand-rolls browser boot,
   scenario injection, "pass until phase X", mulligan keeps, stable-bounds
   waiting. Provide: `boot(scenario, url?)`, `passUntilPhase(page, id)`,
   `clickSprite(page, id)`, `clickChip(page, id)` — click helpers must wait
   for bounds to hold still across frames (tweens) and re-sample after
   re-dress (pills resize with their labels).
2. **First-class hit-test probe** — `window.__hitTest(x, y)` (testmode only)
   returning the hit chain as NAMED nodes. Turns a five-script forensic loop
   into one evaluate call.
3. **Label the layers** — set `container.label` on world/permLayer/hudLayer/
   handLayer/pickerLayer/arrow/choices so probes and errors read
   "permLayer", not minified "wt"/"jt".
4. **Tier visibility** — the headless client tier crash-failed for a DAY
   after the workspace move (imports pointed at the old engine path) and
   nothing surfaced it. Add the ~15s headless tier to the pre-commit ritual
   for any commit touching mtg/ or engine/; the revived choice-coverage lint
   caught 5 accrued deadlocks the moment it ran again.

Half-day batch, best done just before the next big client push.
