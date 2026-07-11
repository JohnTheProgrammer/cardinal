# Harvested repro fixtures

Auto-written by the seat-fuzz suite (`seat-playability.fuzz.test.ts` via
`src/conformance/repro-harvest.ts`) whenever a match records a violation: each
`<game>-<seed>.json` holds the complete repro — harness meta, run options, the
recorded violations, and the policy-independent root-action transcript.

`repro-regression.test.ts` replays every fixture here through the seat
boundary with all invariants live and asserts it stays clean.

Workflow: a red fuzz run prints the harvested path → fix the bug → the fixture
now replays clean → **commit the fixture with the fix**. It is a permanent
regression test that cost zero authoring. An empty directory is the healthy
state. Delete a fixture only if the mechanic it exercises is intentionally
removed.
