---
name: repo-structure
description: Cardinal monorepo directory/file layout + the test-co-location standard (rewritten 2026-07-09 for the monorepo + game→engine rename + per-card split)
metadata:
  type: project
---

**Cardinal is a monorepo** (npm workspaces, scope `@cardinal/*`) at `~/Code/cardinal/`:
`engine/`, `client/` (PixiJS), `server/` (WS lobby), `protocol/` (wire types),
`assets/` (gitignored; fetch scripts). This doc covers `engine/`.

**Engine core — `src/engine/`** (renamed from `src/game/` on 2026-07-09; barrel
`index.ts` re-exports; import from `../engine/index.js`):
- `utility.ts` — pure leaf helpers (`findEntity`, `getCardBehavior`,
  `getBehaviorByTemplateId`, `updateEntityInState`, `deepFreeze`, `shuffle`/`drawRandom`).
- `actions.ts` — action *constructors* + payload types + the engine reducer registry
  (`engineActionRegistry`, `RESERVED_ACTION_TYPES`, `ENGINE_EVENT_TYPES`) + `validateDsl`.
- `engine.ts` — core lifecycle (renamed from `game.ts`): `createGameState`, `dispatch`,
  `drainQueue`, `settleState`, phase advancement.
- `types.ts` — engine-wide types (moved from `src/types.ts`). `view.ts` — redaction/projection.
The engine core is card-game-AGNOSTIC; `src/tests/engine-purity.test.ts` guards that
`engine/` and `session/` import nothing from `dsls/`.

**Sessions — `src/session/`**: `LocalMatchSession` (in-process reference host) +
`MatchSession`/`SeatHandle` types. Seats only ever see `playerView`/`playerDelta`
output, JSON round-tripped.

**DSLs — `src/dsls/`**: shared patterns in `shared.ts`; each game is a DIRECTORY with a
`dsl-ref.ts` late-binding module (index assembles + binds; sibling modules call
`getXDsl()`, which throws pre-bind — the lazy-circular-import pattern is RETIRED).
- **`src/dsls/mtg/`** — `types.ts`, `utils.ts`, `writes.ts`, `actions.ts`, `phases.ts`,
  `dsl-ref.ts`, `index.ts`, `decks.ts`. **Cards are per-card directories**
  `cards/<id>/` each holding `card.ts` (def), `oracle.json` (official Scryfall oracle
  text — source of truth), and (where tested) `card.test.ts`. Shared keyword machinery
  in `cards/shared/`; the hand-written `cards/index.ts` assembles the 683-card registry
  (no codegen). `cards.ts` now holds only `mtgCardTypes`.
- `src/dsls/hearthstone/`, `src/dsls/grand-archive/` — same dir+dsl-ref shape.

**Tests — co-located + categorized.** jest (ts-jest) uses DEFAULT `testMatch`, no
`roots` restriction, so **any `*.test.ts` under `engine/` is discovered** — this is what
lets tests live next to code:
- **Per-card**: `src/dsls/mtg/cards/<id>/card.test.ts` (28 so far).
- **Per-mechanic MTG**: `src/dsls/mtg/tests/*.test.ts` (111 files, migrated from the old
  `src/tests/mtg.test.ts` monolith which is DELETED) + `tests/harness.ts` — the test
  BARREL (`makeState`, `act`, `readyCreature`, `mtgCard`, drivers, re-exported toolkit).
  Co-located tests import `../../tests/harness.js`; per-mechanic files import `./harness.js`.
- **Engine / cross-game / guards** stay under `src/tests/`: `game.test.ts`,
  `view.test.ts`, `rng.test.ts`, `session.test.ts`, `phase-routing.test.ts`,
  `grand-archive.test.ts`, `hearthstone.test.ts`, plus guards `engine-purity.test.ts`,
  `cards-registry.test.ts`, `mtg-oracle-files.test.ts`, `mtg-enumeration-soundness.test.ts`,
  and `fixtures/` (registry baseline). Goldens: `mtg-golden`, `grand-archive-golden`.
- Full suite currently ≈ **162 suites / 2517 tests**. Run:
  `NODE_OPTIONS=--experimental-vm-modules npx jest`.
- Lesson (still true): many well-named small files beat one megafile — don't conflate
  "fewer files" with "less mess."

**Simulation — `src/simulation/`**: greedy deterministic bots (`mtg-greedy.ts`, `greedy.ts`)
+ `simulate.ts`. Test-tooling only; game-coupled by design (excluded from the purity guard).

`tsconfig` has NO `noUnusedLocals` (generous imports don't error), but paths use explicit
`.js` + `nodenext`, so directory imports need `/index.js`. See [[engine-vs-dsl-layering]],
[[action-construction]], [[cardinal-monorepo]] (auto-memory).
