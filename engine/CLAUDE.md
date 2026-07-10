# Card Game Engine

A headless, pure-functional, immutable TypeScript/ESM rules-enforcement engine
for card games. North star: take a description of rules/cards and enforce it.
The ENGINE owns game-agnostic primitives (moving entities, modifying raw
values, randomness, visibility, the dispatch lifecycle); each DSL
(`src/dsls/<game>/`) implements its game's rules using those primitives.
Purity and determinism are load-bearing (MCTS/replay): no `Date.now`, no
ambient randomness (seed+nonce only), state is deep-frozen.

This is the `@cardinal/engine` workspace of the **Cardinal** npm-workspaces
monorepo (`engine/`, `client/`, `server/`, `protocol/`, `assets/`). Consumers
import the engine's SOURCE (no dist build) via the `@cardinal/engine` alias.

## Onboard before non-trivial work

1. `docs/spec.md` — the architecture. Minimum: §3 (lifecycle & the setup→play
   gate), §4.1a (dispatch semantics & THE SIMULTANEITY LAW), §6 (effects),
   §9 (pending choices — THE TOTALITY LAW), §15 (mulligans).
2. `docs/patterns.md` — the cross-DSL pattern catalog: every established
   mechanism (replacements, cost patterns, choices, damage/death, decks) with
   its reference client. READ IT BEFORE CONCLUDING SOMETHING DOESN'T EXIST —
   many mechanisms are proven in a different DSL than the one you're editing.
   Establishing or extending a pattern ⇒ update the catalog in the same commit.
3. `memory/MEMORY.md` — index of project memory; `memory/mtg-stack-plan.md`
   is the full decision log, newest entries first near "Still open".
4. For MTG card work: each card is self-contained in
   `src/dsls/mtg/cards/<id>/` — `card.ts` (impl), `oracle.json` (official
   Scryfall oracle text — THE per-card source of truth). Tests are TWO-TIER:
   the ~28 pattern-ESTABLISHING reference cards carry a co-located `card.test.ts`
   (behavior verified against the oracle); the ~540-card VOLUME is batch-covered
   by the ~111 central test files under `src/dsls/mtg/tests/` (`wave-*` etc.).
   Don't assume a given card has its own test. Fetch cache: `docs/mtg-oracle.json`
   (+ `docs/mtg-cards-list.txt`), pulled by `scripts/fetch-mtg-oracle.mjs` /
   `fetch-missing-oracle.mjs` and written per-card by `generate-card-oracle.mjs`.
   The cube pool is rules-complete; `docs/mtg-cube-plan.md` retains the
   historical wave plan + architecture beachheads, and references
   `docs/mtg-cube-ledger.md` — the completed per-card status/wave tracker (all
   rows done or cut). `docs/characteristic-explainer-design.md` is an
   UNIMPLEMENTED design proposal (its `explainCharacteristics` / `foldWithTrace`
   do NOT exist in `src/`) — don't read it as built behavior. (Grand Archive's
   equivalents were temporary docs, removed 2026-07; GA is complete through
   Wave 4, verified against `api.gatcg.com`.)

## Browser client (`client/` workspace)

PixiJS v8 (WebGL) client — plays Hearthstone, MTG, and Grand Archive against a
greedy AI or a remote seat (see `client/README.md`). It imports THIS engine's
SOURCE via its `@cardinal/engine` Vite/tsconfig alias (`../engine/src`, no dist
build) and is structured as shared `core/` + `runtime/` + `net/` + `shell/` plus
a `games/<game>/` adapter per game (`hearthstone`, `mtg`, `grand-archive`),
mirroring the engine/DSL split. Commands (from `client/`): `npm run dev`,
`npm run build`, and the Playwright e2e harnesses under `e2e/` (system chromium
against `vite preview`). Client rule #1: `Table.sync(state)` is the sole
authority for what's on screen; the delta journal only decorates transitions.
Renaming/moving the engine `src/` breaks the alias — update
`client/vite.config.ts` + `client/tsconfig.json` together.

Card defs carry PRESENTATION fields the engine never reads: `text` (oracle
text — when adding/changing a card's behavior, update its text in the same
edit), `race` (HS), and optional `art`. Art crops live at the monorepo top
level in `assets/<game>/<templateId>.jpg` (art-only, no full scans — clients
render their own frame; procedural fallback for missing files), populated by
`node scripts/fetch-hearthstone-art.mjs` / `fetch-mtg-art.mjs` /
`fetch-ga-art.mjs` (they write `../assets/<game>`; Scryfall rate-limits — rerun
after a minute on 429s; existing files are skipped).

## Match sessions (`src/session/`)

The protocol boundary between a match HOST and its CLIENTS —
`MatchSession`/`SeatHandle` types plus `LocalMatchSession`, the in-process
reference host. A seat only ever receives `playerView`/`playerDelta` output,
JSON round-tripped (functions/undefined cannot cross even in-process). Hosts
take the RAW pre-settle state (`buildHearthstoneState`) and run `settleState`
themselves so per-seat setup journals scrub correctly. Bots are host-side
`BotDriver` policies over full truth (`src/simulation/greedy.ts` is the
stepwise HS one; simulate.ts stays untouched — goldens lock its trajectory).
Every `SeatUpdate` also carries `actions` — the host's `availableActions`
for that seat (empty when it isn't their move) — so clients build affordances
from the host's answer instead of re-deriving rules; `SeatHandle.actions()`
gives the current list. Session rule: nothing in `session/` may hand a seat
unredacted state. Tests: `src/tests/session.test.ts`. The browser client
consumes a seat exclusively — it has no access to full truth, derives every
affordance (glows, target lists, end-turn) from `actions`, and cannot tell a
bot from a remote player.

DECKS ARE NOT AN ENGINE CONCEPT (a deck is just a field of entities the DSL
builds). `createGameState(dsl, seed, n, setupConfig)` builds the structural
skeleton then calls `dsl.setup.onSetup(skeleton, setupConfig)` DIRECTLY —
the opaque per-player input (convention `{[pid]: {decks: {main: [...]}}}`)
never rides the state (no TurnState field, nothing to clean up or redact);
settleState only starts the clock. onSetup hydrates via the shared
`hydrateDecks` helper (`dsls/shared.ts`, deterministic ids
`<pid>_<deck>_card_<n>` — goldens depend on the scheme), shuffles with the
engine's seeded `shuffle` primitive (seed+nonce — clients/shells never order
cards), and deals. Setup is an UNLOGGED pure transform: no DECK_HYDRATED
events; the settle delta names no cards.
Legality lives in game-module exports (`validateHearthstoneDeck` /
`validateMtgDeck`; `isDeckable*Card` filters builder pools;
`validateSingleDeck` in shared.ts is the reusable size/copy checker),
enforced OPT-IN at the host boundary: `buildHearthstoneState`/`buildMtgState`
`({validateDecks: true})` throws on illegal decks — tests/sandboxes keep
using synthetic mini-decks by default; hosts accepting player-supplied decks
(client shell, future lobby server) turn it on. Named builtin decks:
`HEARTHSTONE_DECKS`/`HS_HERO_POWERS`, `MTG_DECKS` in decks.ts.

MTG payment follows CR 601.2g-h: CAST_SPELL / ACTIVATE_ABILITY guards accept
whenever `planManaPayment` (mtg/utils.ts — exact: pools first, then untapped
sources, most-constrained producer per colored pip) finds a plan; their
executes emit the plan's taps as part of payment. NO pre-floated mana is
required to cast; manual TAP_LAND floating still works and is spent first.
A {T}-cost ability's own source is excluded from its plan. Goldens unchanged
(the zero-tap path emits identical actions).

MTG also has enumerate hooks (all player-facing actions; combat offers are
SINGLES — `{attackerIds:[x]}` legal means x may attack; clients compose the
real declaration and the guard validates it. Multi-mode spree combos are
deliberately not enumerated). `buildMtgState` is the session factory;
`src/dsls/mtg/decks.ts` exports the golden decklists. Untargeted spells must
NOT get targeted enumeration shapes (the guard tolerates stray targets — the
enumerator is what keeps offers meaningful).

## Commands

Run from `engine/` (or `npm test -w @cardinal/engine` from the repo root).

- `npm test` — full suite (jest via `node --experimental-vm-modules`). The
  script pins `--maxWorkers=4 --workerIdleMemoryLimit=1G` because an uncapped
  run once spawned enough workers to OOM the machine; always keep these flags
  (add them to any raw `npx jest` invocation too).
- Single file: `NODE_OPTIONS=--experimental-vm-modules npx jest --maxWorkers=4 --workerIdleMemoryLimit=1G <path>` — tests
  live under `src/tests/`, `src/dsls/mtg/tests/`, and co-located
  `src/dsls/mtg/cards/<id>/card.test.ts`.
- `npx tsc --noEmit` — type check (strict).

## Load-bearing rules (violations have caused real bugs)

- **Engine vs DSL two-gate heuristic**: engine changes only for things that are
  (1) implementable with zero game knowledge AND (2) universal across games.
  When two DSLs need the same pattern, promote it to `src/dsls/shared.ts`.
- **The simultaneity law (spec §4.1a)**: sibling actions compute against one
  snapshot and apply serially. Dependent sequences must be continuation
  chains; prefer relative `add` over absolute `set`; id mints need the
  required `uniq` params; thresholds use ordinal events computed at emit time.
- **The totality law (spec §9)**: every pending choice must have a satisfiable
  answer (a decline arm, or the poster verifies satisfiability) — an
  unsatisfiable choice under the freeze is a hard deadlock.
- **Hook actions resolve under the state they were declared for**: the
  setup→play gate (`GameDefinition.setup.shouldAdvance`) and pre-advance
  `onExit` draining both exist for this; don't hand-roll clock deferrals.
- **dsl-ref pattern**: DSL modules never import their own `index.ts`; they use
  `dsl-ref.ts` (`getXDsl()`, bound once by index). Circular imports with
  silent-undefined failure are the disease this cures.
- **Golden canaries** (`mtg-golden.test.ts`, `grand-archive-golden.test.ts`,
  hearthstone's `demo-1`, `simulate.test.ts`): deterministic full games. If an
  intended mechanics change shifts a delta count, regenerate the number IN THE
  SAME COMMIT and verify winner/turns/health stayed sane. Never delete them to
  go green. (GA golden: Lorraine beats Rai both seeds — seed 1 by decking turn
  65, seed 2 by champion death turn 62; run it to reprint the values.)
- **Test conventions**: every new trigger/choice-poster/counter-writer gets a
  BATCHED test (two sources one event, or one source two events in a batch) —
  single-firing tests missed 6/6 historical simultaneity bugs. Any test loop
  that dispatches must check `res.error` and carry an iteration bound. Every new
  choice-poster must also be ENUMERABLE at the seat boundary — a compound answer
  the generic soup can't brew (id array, partition, division, bijection, symbol
  string) MUST author `enumerateAnswers` (`cleanup_discard` is the reference) —
  and carry an `answerShape` declaration (`src/dsls/mtg/answerShapes.ts` /
  `@cardinal/protocol` interaction-shapes); the seat-playability fuzzer ratchet
  (`seat-playability.fuzz.test.ts`, STALL 0) and the interaction-shape conformance
  suite (`interaction-shapes.conformance.test.ts`, TOTALITY + HONESTY) enforce it.
  DECISION-INFORMATION — two layers. (1) GENERIC INVARIANT (cross-game, enforced
  by the seat-fuzzer's VISIBILITY check): any entity id a pending choice DOES name
  in its params must RESOLVE in the chooser's own redacted view (resolvability, not
  face visibility — a face-down shell that resolves passes). It never fires for a
  DSL that names no ids, so a bluffing game where hidden decision-information is a
  mechanic is not forced to comply; a template that deliberately names ids the
  chooser can't see declares `blindIds: '<justification>'` (skipped + reported,
  never silent). (2) MTG CONVENTION (strong form): a choice about hidden-zone cards
  REVEALS them to the chooser for the choice's duration (reveal with the post,
  conceal in the continuation — Opt/surveilLand/duress reference) AND names them in
  params with an `…Id` key (surveil's `cardId`) so the generic invariant has
  something to check.

## Current state (2026-07)

MTG (~683-card cube pool including planeswalkers), Hearthstone, and **Grand Archive** are all
rules-complete for their implemented pools. MTG/HS carry mulligans on the
shared pending-choice machinery + the setup→play gate. A **seat-contract layer**
now spans all three games: every choice template declares an interaction shape
from the closed protocol vocabulary (`protocol/src/interaction-shapes.ts`;
MTG stamps via `src/dsls/mtg/answerShapes.ts`) and the seat boundary is
enumeration-complete (compound-answer choices author `enumerateAnswers`) —
enforced by `interaction-shapes.conformance.test.ts` (TOTALITY + HONESTY) and the
`seat-playability.fuzz.test.ts` ratchet (STALL 0). That fuzz ratchet is the
engine-side member of the **Affordance-Completeness suite** — the cross-workspace
system proving every DSL-offered action is reachable and host-accepted (client
members live in `client/e2e/`; naming vocabulary in `client/CLAUDE.md` — don't
call it "the harness" or "trajectory tests", those name different things). GA lives in
`src/dsls/grand-archive/` (a directory with dsl-ref; the old
`src/dsls/grand-archive.ts` skeleton is gone) and is built through Wave 4 of
`docs/grand-archive-plan.md` (allies/triggers, enlighten, targeted damage,
scry/glimpse, regalia/weapons/durability, team auras, prevention, Cleave,
Efficiency + additional/optional costs, Spirit Blade specials, delayed
triggers). GA combat runs on **detached engine phases** (combat_declaration → …retaliation
→ …damage, absent from the turn's phase list) reached and unwound via the
engine's `PhaseDefinition.next` routing hook (see patterns.md "Phase successor
routing"); the combat pseudo-entity survives as pure data (no step counter —
the phase pointer is the step). GA's card-spawned choices use MTG's
**inline+lift** pattern:
author under `choices: { <key>: … }` on the card def; `liftInlineChoices`
(GA `index.ts`) hoists each to a `type:'choice'` template id
`choiceTemplateId(cardId, key)` and throws on collision — so a choice id can
never shadow a card. A full-game golden canary now locks GA's trajectory
(`grand-archive-golden.test.ts`, Lorraine vs Rai starter decks). Next: continue
the wave plan. Note: `api.gatcg.com` 403s default urllib — send a `User-Agent`
header.

Engine-wide types live in `src/engine/types.ts` (the engine core is `src/engine/`,
renamed from `src/game/`; the lifecycle module is `engine.ts`, renamed from
`game.ts`). The client imports the types as `@cardinal/engine/engine/types.js`.
