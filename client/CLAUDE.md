# Cardinal browser client — agent guide

PixiJS v8 client for the Cardinal engine. Architecture: see `README.md` and the
engine's `CLAUDE.md` "Browser client" section. This file is the **test-tier
policy** — read it before running e2e.

## UI language — affordance colors + button verbs (LOAD-BEARING, codified 2026-07-10)

Two closed vocabularies. Both are enforced by convention, not a linter — obey
them in every new surface. Colors live as named tokens in `src/theme.ts`
(`COLORS.*`); never hardcode the hex.

**Affordance OUTLINE colors** (what a permanent/card offers *right now*):

| meaning | color | token |
|---------|-------|-------|
| actionable / playable / activatable NOW (hand playables, graveyard playables, activatable permanents, a creature that may still attack) | GREEN | `selectableOutline` |
| targeted / part of a STAGED target set | ORANGE-RED | `selectedOutline` |
| WAS actionable, now SPENT (a tapped-out attacker, a used-up card) — desaturated, never invisible | DULL | `spentDull` |

Combat declaration is treated as an "activatable" in the UI even though CR
doesn't model it that way: an attacker you may still declare glows GREEN, a
committed/tapped-out one goes DULL, a staged attacker's target chip is ORANGE-RED.

**Button VERBS — use EXACTLY these three words, with these colors**, on every
confirm bar / choice overlay / combat commit:

| verb | when | color | token |
|------|------|-------|-------|
| **CONFIRM** | commit a STAGED action (auto-composed or hand-built) — reversible until you press it | GREEN | `confirmGreen` (+ `confirmGreenBg`/`confirmGreenBorder` for the enabled pill) |
| **CANCEL** | an UNDO — back out of staging, reversible, no game consequence | DULL red | `cancelDullRed` |
| **DECLINE** | a REAL, IRREVERSIBLE game choice (skip a may-ability, decline a target, "no attacks") | BRIGHT red | `declineBrightRed` |

`ConfirmBar`/`RailConfirm` (`src/runtime/`) and the choice overlays
(`games/mtg/choices.ts` `button`, `ui/shapes/shapeOverlay.ts`) already apply
this — `choices.ts` centralizes it in `verbColor(label)` so a `CONFIRM…`/
`CANCEL…`/`DECLINE…` label is colored by its verb automatically.

**SMART CAST is its own dial** (user decision 2026-07-11, batch 6 C; made
FULLY independent in batch 7 A): auto-pay on cast (smart cast, default ON —
'Pay: Auto') and auto-pass (smart priority) are independent dials — the pay
dial ALONE decides payment, in every priority mode. Both are SETTINGS, not
game actions: they live bottom-aligned in their own rail cluster, apart from
the action verbs (batch 7 B — controls are verbs, settings are dials). Manual pay: the cast is HELD stamped `poolsOnly` (the
ENGINE refuses to auto-tap — `planManaPayment` opts, DSL-level), the held card
raises staged-orange out of the hand, non-participants dim, hand green goes
dark (green = actionable NOW, only in mode 'none'), and CAST arms only when
the float covers the cost. The payMana mode survives its own mana taps
(`setInputEnabled` exempts it). Guard: `e2e/mtg-manual-pay.mjs`.

**CONFIRM is visible from FIRST RENDER, disabled until armed** (user decision
2026-07-11, batch 6): on every staged pattern the committing verb renders
IMMEDIATELY; before a valid selection it is GRAYED and inert (`verbButton`'s
`setEnabled` in both `choices.ts` and `shapeOverlay.ts`), never absent — a
late-appearing confirm reads as "my selection tap commits". Validity gates by
family: staged-pick → a card staged; count families → exact/windowed count
reached; division → full amount divided; order → fully ordered; London
mulligan → N bottomed. Keep the pre-existing invalid-tap toast as a belt.
Guard: `e2e/mtg-choice-soup.mjs` asserts present+disabled pre-stage,
armed post-stage. Card-specific
choice verbs that are NOT one of the three words (e.g. "Pay {2}" / "Don't pay")
stay neutral parchment — the three-verb language is for the generic
stage/commit/skip controls, not per-card wording.

**Auto-compose but never auto-submit** (user decision 2026-07-10): a
single-legal-target ability auto-COMPOSES its target and STAGES it (orange) with
an explicit green CONFIRM — it must never submit on its own. `choices.ts`
`stageForcedTarget` is the reference surface.

**The Choice Overlay and its card surfaces** (named 2026-07-11, batch 6 — the
modal that renders pending choices: mulligans, picks, non-active-field views;
MTG's implementation is `games/mtg/choices.ts` `MtgChoiceOverlay`). Its three
card-layout modes are a closed set:

| surface | when | behavior |
|---------|------|----------|
| **Fan Row** (`cardRow`) | one row of cards (mulligan hand, reveals, staged picks) | overlap-don't-shrink: readable size, gap squeezes to 28% of card width under pressure |
| **Card Grid** (`renderCardGrid`) | ≤24-card pools | height-first sizing, rows fan under width pressure |
| **Scroll Grid** (`renderScrollGrid`) | 25+ pools / enlarged prefs | masked viewport, wheel scroll, type-to-filter |

**Hover-to-front is the fan's READING mechanic, not an action affordance**:
EVERY card on these surfaces floats to the front and grows on hover — display-
only and inert context cards included (zIndex 450, under the 500 button tier).
Tap-ability is wired separately and only where an answer exists. Batch 6
regression lesson: gating hover on tap-ability killed mulligan-hand reading;
the guard lives in `e2e/mtg-hotseat.mjs`.

## The smart-priority contract (Arena parity; deviations are LISTED here)

`runtime/priorityControl.ts` — one decision table, shared MTG/GA. SMART mode
auto-passes a priority window unless one of these holds it (checked in order):

1. **Own pending choice** — always a stop (an opponent's choice freezes the
   game but is not ours).
2. **Game-specific hold** (`extraHold`) — MTG: a block declaration is pending.
3. **Marked phase stop** — the rail's per-phase marks; an explicit mark always
   wins, even over an unanswerable stack.
4. **Respondable live stack** — a stack holds only when `hasReactivePlay()`
   (an affordable instant/flash CAST_SPELL offer or a non-mana
   ACTIVATE_ABILITY; mana abilities never count). Your OWN fresh top-of-stack
   auto-passes (no hold-priority-to-chain by default — batch 4 E).
5. **Reactive combat window** (batch 6 E) — an empty-stack window in a
   DECLARED combat step (`reactivePhases`: MTG combat_attackers /
   combat_blockers / combat_damage) holds whenever `hasReactivePlay()` — the
   last chance to act before blocks/damage. Mana-only hands sweep on.

Everything else auto-passes — including empty non-combat windows while you
hold an instant (castability is proactive, not a stop; mark the phase or use
FULL). PASS-TURN (one-shot) sweeps everything except your own pending
choices, `extraHold`, and a respondable stack — it outranks marked stops AND
reactive combat windows by design. FULL mode never auto-passes anything.

**Deliberate Arena deviations**: (a) your own fresh cast auto-passes instead
of holding to chain; (b) PASS-TURN stops for a respondable stack even
untargeted (Arena only stops when targeted); (c) GA's combat decisions ride
pending choices, so rule 5's set is empty for GA. Unit proofs:
`e2e/priority-stop.test.ts` — extend it with any behavior change, and record
new deviations HERE in the same commit.

## The game-log contract (batch 8 A — logs are the unified REVEAL surface)

User direction: the reveal ZONE stays minimal (appears on reveal, art only);
the LOG carries the authoritative record. `games/mtg/logFormat.ts` implements
this contract — a game event in the ALWAYS list that doesn't produce a line is
a bug, and a new mechanic must slot its events into a category here:

**ALWAYS logged** (with the viewer-visible name whenever the id resolves):
- turn/phase transitions; every priority pass (dim);
- casts (name + options + targets), land plays, ability activations,
  mana taps (dim);
- resolved choices (`describeChoice` — targets, discards, blocks, modes…);
- zone transitions: enters-battlefield, deaths, discards, exile, transforms;
- combat: attack/block declarations, spell countered;
- **life changes**: every applied loss/gain ("P2 loses 3 life") — reads only
  the `ll`-marked applied twin (see engine patterns.md "Journal shape
  warning"), never the replaced original;
- **reveals**: one line per revealed card — "Revealed to P1: Mountain
  (player_2's hand)" — WHO sees it and WHERE it sits (`whereIs`). This covers
  bauble looks, searches (LIBRARY_SEARCHED names the find when visible),
  landcycling, and every future look/reveal WITHOUT per-card client code.

**Never logged**: engine bookkeeping (counter stamps, markers, effect rows),
redacted information (a reveal line renders only for viewers who may see the
card — the per-seat delta already blanks the rest).

## Naming vocabulary (use these words EXACTLY — they are load-bearing)

Three different things run under `e2e/`; conflating their names has caused real
confusion. The canonical vocabulary:

- **Harness** = PLUMBING only (runners `run-browser.mjs`/`run-headless.mjs`,
  `e2e/drivers/`, shared bootstraps). Never the name of a test suite.
- **Browser trajectory tests** (a.k.a. trajectory/smoke scripts) = generic
  client health in representative scenarios — `smoke.mjs`, `shell.mjs`,
  `layout-audit.mjs`, `mtg.mjs`, `mtg-saga.mjs`, etc. Scenario-based, NOT
  exhaustive; they prove the client renders and interacts, not that every card
  is playable.
- **The Affordance-Completeness suite** = the proactive bug-finding system:
  every action a card's DSL offers must be reachable through a rendered
  affordance and host-accepted, swept over the WHOLE card pool — so an
  unreachable action fails CI instead of surfacing mid-game. Members:
  `affordance-sweep.test.ts` (headless, all cards — the exhaustive core),
  `affordance-sweep.mjs` (browser render spot-check), `ui-fuzz.mjs` (the laws in
  motion — incl. LAW #4, zero rejection toasts in LOCAL driven play),
  `mtg-decision-render.mjs` (decision-information rendering: context cards +
  source-art fallback), and engine-side `seat-playability.fuzz.test.ts` (offers
  dispatchable at the redacted seat boundary + the DECISION_INFO invariant:
  choice-param ids must resolve in the chooser's redacted view). When discussing
  "the system that finds card playability bugs for us", THIS is its name — not
  "harness", not "trajectory".

  The suite enforces TWO axes: **actionability** (every offer reachable +
  host-accepted — the original law) and **decision information** (the human can
  SEE what they're deciding and gets no false errors — added 2026-07-10 after
  dogfooding; engine mirror: the DECISION-INFORMATION rule in engine/CLAUDE.md
  test conventions + docs/patterns.md Visibility row). The client-side class
  fixes are single-code-path (choices.ts `contextCards` resolver for ALL choice
  families; table.ts source-art resolution for ALL stack pseudo-entities), so
  the browser guards pin reference instances of each path rather than sweeping
  per card.

## Test tiers — what to run, when

The `e2e/` directory holds TWO populations. Know which you need:

- **Headless** (`e2e/*.ts`, incl. `*.test.ts`) — in-process LocalMatchSession
  proofs + pure coverage guards. Fast, no browser, no build, no server.
- **Browser** (`e2e/*.mjs`) — drive the real UI with Playwright + system
  chromium under SwiftShader. SLOW: ~30–90s of real UI PER script.

Policy for every change:

1. **Always**: `npx tsc --noEmit` and `npm run test:headless`. Both are cheap
   (seconds) and gate every change. Do them before you claim a change works.
2. **`npm run test:e2e` ONLY when you changed rendering/interaction code**
   (anything under `src/ui/`, `src/core/`, `src/runtime/`, a game adapter's
   sprites/animator/overlays, or gesture/targeting code). Pure protocol/adapter
   logic is already covered by the headless tier.
3. When you do run the browser tier, **prefer the single relevant script** via
   the filter — do not sweep all of them:
   `npm run test:e2e -- <name>` (substring match, e.g. `-- mtg-cast`).
4. **Full-tier sweeps are CHECKPOINT gates, at most once per task.** Diagnose a
   failing script by running IT standalone (`node e2e/<script>.mjs <url>` against
   one preview) and reading its output — never by re-running the whole tier to
   "see if it happens again." A full sweep costs ~9 min of wall-clock and burns
   agent tokens on babysitting; repeated sweeps as a diagnostic loop is the
   exact ritual this policy exists to prevent. One sweep to measure, standalone
   runs to diagnose, one sweep to confirm.

`npm test` = headless + build (`tsc --noEmit && vite build`). It does NOT run
the browser tier — that stays opt-in per rule 2.

## Runners

- `npm run test:headless` (`e2e/run-headless.mjs`) — runs all `e2e/*.ts` in
  PARALLEL via tsx. Filter: `npm run test:headless -- <name>`.
- `npm run test:e2e` (`e2e/run-browser.mjs`) — builds ONCE, boots ONE
  `vite preview`, runs the browser `.mjs` CONCURRENTLY against it (up to
  `E2E_CONCURRENCY`, default 4; each script gets its own chromium and the URL as
  `argv[2]`, so it stays runnable standalone, e.g. `node e2e/smoke.mjs`).
  Interleaved output is prefixed `tag |` per line. `E2E_CONCURRENCY=1` forces
  sequential; `SKIP_BUILD=1` reuses `dist/`; `PORT=` overrides 4655.

Never boot `vite preview` + chromium per script by hand — that pays the ~12s
build EACH time. The runner shares the build and the server; that is the whole
speed win.

## Test mode, pacing, budgets — new tests are designed TO budget

**`?testmode=1` is the e2e speed switch.** It (a) collapses every tween AND
every `wait(ms)`/auto-pass pause to instant (`core/tween.ts` `setZeroAnim`), and
(b) defaults the render path to its cheapest form — resolution pinned to 1× and
MSAA off (both overridable with `?res=`/`?aa=`). Under headless SwiftShader the
2–3× supersampled, AA'd backing store is the wall-clock wall (CPU rasterization),
so (b) is the single biggest lever; (a) removes animation pacing so a tier's turn
rate is limited by engine+render only. `Table.sync(view)` is authoritative, so
skipping the in-between frames never changes the state a test asserts on. Browser
scripts pass `?testmode=1` (not `?fast=N`, which only scales for humans).

**waitForFunction MUST use interval polling** (batch 8 checkpoint find):
the default RAF-based polling STARVES under 4-way SwiftShader contention —
a TRUE predicate can sit unfired for 10+ seconds (measured: the state dump
taken after the "timeout" showed the awaited condition satisfied). Always
pass `{ polling: 250 }` (or similar) on state-gating waits; standalone runs
have healthy RAF and will never show this class.

**Await sync signals, not fixed sleeps.** `window.__game.busy` clears when the
client is done animating/queuing; poll it (or a state predicate) instead of
`waitForTimeout`. Locate UI by its real position (walk the pixi tree for the
button's label — see `mtg-cast-dialog.mjs`'s `clickLabel`), never a hard-coded
`(STAGE_W/2, y)`: dialog CONFIRM/CANCEL sit at `STAGE_W/2 ∓ ~130`, and a
dead-center click lands in the gap and silently does nothing.

**fullgame turn cap.** `fullgame.mjs` runs CAPPED (default 15 turns — exercises
mulligan → casts → combat → deaths → hero power → choices) in the tier; the
nightly variant passes `--full` for an uncapped game to lethal (`--turns=N` sets
an explicit cap). Capped ≈ 57s standalone under testmode.

**Wall-clock budgets, enforced by the runner (RED if exceeded, even all-green):**

| tier    | budget  | env               |
|---------|---------|-------------------|
| headless| ≤ 30s   | `HEADLESS_BUDGET_MS` |
| browser | ≤ 12min | `E2E_BUDGET_MS`   |

The browser budget is a **hang-clarity backstop, not an efficiency target**
(user call, 2026-07-10): the full sweep is a checkpoint gate, measured 612s
all-green at concurrency 4 on 8 cores, and the REAL hang detection is the
per-script silence watchdog + liveness prints (machine-speed independent).
Keep concurrency at 4 — a measured c6 run thrashed (+50-60% per script, false
stalls). Over budget the runner prints a RED line naming the slowest scripts
and exits non-zero. **Standing rule: design a new test TO budget from the
start** — `?testmode=1` on, sync-await not sleeps, inject via
`debugIntent`/scenario instead of playing through setup. Never build a test
slow and "optimize later." Full-game scripts must print per-turn liveness so
slow-under-contention reads as alive, not hung (per-script TIMEOUT ceilings in
the runner are contention backstops for liveness-clear scripts, not targets).

Both runners SELF-TERMINATE hangs — never sit watching a test wondering if it
is slow or stuck:

- **Silence watchdog**: a script with no output for the staleness window (180s
  browser / 45s headless — healthy SwiftShader scripts have silent stretches
  past 90s, measured) is killed and recorded `STALLED`, with its last output
  lines printed as the stall location.
- **Wall-clock ceiling**: 5 min browser / 2 min headless (per-script overrides
  in the runner), recorded `TIMEOUT`.
- The tier ALWAYS runs to completion; one bad script cannot wedge it.
- On `STALLED`, read the recorded "last output before stall" in the summary to
  locate the stall — do NOT re-run and watch.
- A browser script that legitimately goes quiet for long stretches gets a cheap
  per-step progress print (see fullgame.mjs's per-turn line), not a wider
  default window.

## The Affordance-Completeness suite (the GLUE tier)

The engine tier proves RULES; the seat fuzzer proves offers are dispatchable at
the redacted boundary; the shape/claims guards prove every offer TYPE is
claimed-or-fallen-back. The client's own law closes the last gap:

> **Every offer in a seat's `availableActions` must be reachable through a
> RENDERED affordance, and every affordance's submission must be host-accepted.**

**The hook (test-only, `src/games/mtg/`).** Gated behind `?testmode=1` (or a
dedicated `?introspect=1`); pixi-free so it is cheap in a tight loop. The
controller installs on `window`:

- `__affordances()` → the current render's `AffordanceModel` (`affordances.ts`):
  every offer bucketed to the gesture that CLAIMS it (`claims.ts` registry) with
  its rendered affordance `kind` (`button` · `hand-card` · `permanent-menu` ·
  `mana-source` · `choice-widget` (the 14 shape kinds) · `combat-stage` ·
  `fallback`), a `reachable` flag + `reason`, a composed `driveAction`, and
  `violations` (entries that are NOT reachable — a claimed offer whose subject is
  in no rendered zone, e.g. the `CAST_PREPARED_SPELL` class). It NEVER re-derives
  rules — it reads the acting seat's `state` + `actions`, the same inputs
  `table.sync` draws from.
- `__drive(index, {submit})` → drives one entry to a HOST verdict through the
  same intent path a gesture's confirm takes. `submit:false` (default) PROBES
  (`match.probe` — acceptance without mutating the game); `submit:true` plays it.
- `__mtgCards()` / `__mtgRig(cardId)` → the deckable-card universe + a from-hand
  rig scenario (card in hand + basic-land pile + vanilla targets) for one card.

`e2e/drivers/index.mjs` — one driver per affordance KIND (closed vocabulary);
every kind drives via the hook (composition lives host-side in `driveAffordance`).

**The sweeps enforce the law two ways (the split the budget forces):**

- `e2e/affordance-sweep.test.ts` (HEADLESS, all cards) — the affordance MODEL is
  pure, so for EVERY deckable card (~590) it rigs the card's primary offer,
  computes the model, and asserts: no `violations`, the primary surfaces + is
  reachable, and its `driveAction` is host-accepted (`dispatch` → no error).
  ~1.4s for the whole pool; runs in the headless tier. Violations are FINDINGS
  (printed with card id + offer type) that FAIL the run.
- `e2e/affordance-sweep.mjs` (BROWSER, render spot-check) — proves the model
  actually RENDERS + drives through the real controller/pixi. A full page rebuild
  per card is ~5s, so the tier default is a small `SWEEP_CAP=8` sample;
  `SWEEP_CAP=0` runs the full render sweep (minutes — offline only),
  `SWEEP_SUBMIT=1` also fully plays one representative per affordance kind.
- `e2e/ui-fuzz.mjs` (BROWSER) — plays seeded games choosing moves ONLY through
  the hook, asserting the law in motion: no un-affordanced offer, no rejected
  drive, no stall. Step-capped + duration-knobbed (`FUZZ_SEEDS`, `FUZZ_STEPS`)
  so the default fits the tier; prints a drive census by affordance kind. Each
  browser step is slow (real UI + bot pump), so keep the default step count low
  and raise `FUZZ_STEPS` only for offline soak runs.

## Infra-limited scripts (need a running socket server — excluded by default)

- `e2e/net-disconnect.test.ts` — needs the ws server on :4620. NOT in
  `test:headless`; run it via the server harness with `URL`/`SERVER_PID` set.
- `e2e/net-takeback.test.ts` — consent-takeback flow (lobby toggle → request →
  ACCEPT rewinds / REFUSE no-ops). Needs the ws server on :4620; excluded from
  `test:headless`, run it with `URL` set against a booted server.
- `e2e/mp.mjs` — multiplayer, needs the ws server on :4620. Skipped by the
  default `test:e2e` sweep; target it explicitly (`-- mp`) with a server up.

## Hard rules

- Do not weaken a test to make it green. If a guard fails, fix the code or the
  data it guards, not the guard.
- Nothing under `../engine/` is yours to edit from here.
