---
name: implement-mtg-cards
description: Implement or batch-implement MTG cards in this repo's MTG DSL (src/dsls/mtg/). Use when adding one or more Magic cards to the cube, extending a mechanic, or running a card-implementation batch. Encodes the onboarding pointers, the per-card procedure, the recurring gotchas, and the fresh-context batch-orchestration recipe. Trigger on "implement <card>", "add these MTG cards", "next wave of cube cards", "batch of cards", or follow-up card work.
tools: Read, Edit, Write, Bash, Grep, Glob, Agent, Task
---

# Implement MTG cards

A playbook, **not** a machinery catalog. The machinery lives in living docs — this
skill points at them and encodes the *procedure* + the *gotchas* + the *batch
recipe*. If something here disagrees with the code, the code wins; fix the skill.

## Onboard first (pointers, never copies — these are the source of truth)

- **`docs/patterns.md`** — the cross-DSL mechanism catalog: every established
  mechanism with its reference client. **READ IT BEFORE CONCLUDING A MECHANISM
  DOESN'T EXIST** — many are proven in a different DSL than the one you're editing.
  Extending or establishing a pattern ⇒ update this catalog in the SAME commit.
- **`src/dsls/mtg/cards/<id>/oracle.json`** — the card's official Scryfall oracle
  text. **THE per-card source of truth for behavior.** Never implement from memory;
  verify against the oracle.json first. If a card is new, fetch it into the cache
  (`scripts/fetch-mtg-oracle.mjs` / `fetch-missing-oracle.mjs`, then
  `generate-card-oracle.mjs`) — never synthesize oracle text.
- **`docs/mtg-cube-ledger.md`** — per-card status + recipe notes. Find the row,
  flip it to `done` with a one-line recipe in the same commit.
- **`CLAUDE.md`** (auto-loaded) — the load-bearing rules; §"Onboard before
  non-trivial work" names spec.md sections worth reading for lifecycle/choices.
- **`memory/mtg-stack-plan.md`** — the decision log (newest entries near "Still
  open"); add a batch entry when you finish.

## Key entry points in the code

- `src/dsls/mtg/cards/<id>/` — ONE directory per card: `card.ts` (def —
  `abilities` are lifted uniformly by `liftInlineAbilities`; `manaAbilities` is the
  separate no-stack mana path; both together = "all activated abilities"),
  `oracle.json` (source of truth), `card.test.ts` (its behavior test). Shared
  keyword machinery lives in `cards/shared/`; the hand-written `cards/index.ts`
  assembles the registry (add your card's import line there).
- `src/dsls/mtg/utils.ts` — the helper library (`planManaPayment`/`manaOptionsFor`
  as the ONE mana authority, `mintAbilityOnStack`, `postChoice`, characteristic
  fns, cost algebra). Grep here before writing a new helper.
- `src/dsls/mtg/actions.ts` — CAST_SPELL / ACTIVATE_ABILITY / RESOLVE_TOP_OF_STACK
  and the enumerate hooks.
- `src/dsls/mtg/index.ts` — DSL wiring, `presentationLayers`, trigger collection.
- `src/dsls/mtg/tests/` — per-mechanic test files + `harness.ts`, the test barrel
  (`makeState`, `act`, `readyCreature`, `mtgCard`, the drivers, and the re-exported
  engine/mtg toolkit). A card's own test is co-located at `cards/<id>/card.test.ts`
  and imports `../../tests/harness.js`.

## Per-card procedure

1. **Verify the oracle** against the card's `oracle.json` (for a new card, fetch it
   into the cache + `generate-card-oracle.mjs` first — never synthesize).
2. **Pattern-match**: search `patterns.md` + grep `utils.ts`/`cards/` for an
   existing mechanism or reference client. Reuse before inventing.
3. **Engine-vs-DSL two-gate** (CLAUDE.md): touch `src/engine/` ONLY for something
   both (1) implementable with zero game knowledge AND (2) universal across games.
   Otherwise DSL. When two DSLs need the same thing → `src/dsls/shared.ts`.
   **Ask before any `src/engine/` change; never touch `src/dsls/grand-archive/`.**
4. **Implement.** Set the `text` field to the oracle in the same edit as behavior.
   Prefer relative `add` over absolute `set`; mint ids with the required `uniq`;
   respect the simultaneity law (sibling actions compute vs ONE snapshot).
5. **Seat contract** — a NEW `types:['choice']` template carries TWO obligations
   at the seat boundary (skip if your card posts no new choice template):
   - **Declare its shape.** Every choice template gets an `answerShape` from the
     protocol vocabulary (`protocol/src/interaction-shapes.ts`, 13 kinds). A
     COMPOSABLE answer (the client BUILDS it — arrange a pile, divide damage, name
     a card, a `{discard:[…]}` array) is declared in the curated table
     `src/dsls/mtg/answerShapes.ts` `MTG_ANSWER_SHAPES` (or inline as `answerShape:`
     on the `choices` entry); a small listable answer needs NOTHING — it defaults
     to `{kind:'enumerable'}`. Forget to declare ⇒ TOTALITY fails; declare a shape
     your real answers don't match ⇒ HONESTY fails. Both live in
     `src/tests/interaction-shapes.conformance.test.ts`. A declared shape gets its
     client widget for free.
   - **Enumerate un-brewable compounds.** The generic candidate soup only brews
     single-id / null / boolean / scalar answers — it CANNOT build an id-ARRAY
     (`{discard:[a,b]}`), a partition (`{bin:[…],top:[…]}`), a division
     (`{division:{id:n}}`), a bijection (`{hand:x,bottom:y}`), or a symbol string
     (`{colors:'WW'}`). If your `validateAnswer` demands one of those, AUTHOR
     `enumerateAnswers` (bounded; EVERY answer it emits must pass the template's own
     `validateAnswer`) — reuse the shared `enumerateIdCombinations` /
     `enumerateIdSubsets` from `utils.ts` (`cleanup_discard` is the reference).
     Miss it and the discarding seat is offered ZERO legal answers → a seat-only
     client hard-stalls, tripping the fuzzer ratchet
     (`src/tests/seat-playability.fuzz.test.ts`, `STALL_BASELINE 0`, `<=` assertion)
     and the `src/dsls/mtg/tests/authored-enumerators-sweep.test.ts` sweep.
6. **Batched test** (load-bearing — single-firing tests missed 6/6 historical
   simultaneity bugs): every new trigger / choice-poster / counter-writer gets a
   test with TWO sources one event, or one source two events in a batch. Any
   dispatch loop checks `res.error` and carries an iteration bound.
7. **Docs in the same commit**: `patterns.md` (if a pattern moved), ledger row →
   done, `text` field.
8. **Verify**: `npx tsc --noEmit` and the full suite
   (`NODE_OPTIONS=--experimental-vm-modules npx jest`). Goldens
   (`mtg-golden`, `grand-archive-golden`, hearthstone `demo-1`, `simulate`) must
   stay byte-unchanged — if an INTENDED change shifts a delta count, regenerate it
   in the same commit and confirm winner/turns/health stayed sane. Never delete a
   golden to go green.
9. **Commit** one unit per commit (see CLAUDE.md for the trailer format).

## Gotchas that have caused real bugs

- **Simultaneity law**: sibling mints read the same `entity_seq`/top card → collide.
  Use the Doomed-Traveler stacked-trigger pattern (`mintAbilityOnStack` with the
  firing index as `uniq`) instead of reflexive when two copies can fire on one event.
- **Activated-ability authoring**: an activated ability MUST live in `abilities`
  (lifted → resolvable + graftable) or `manaAbilities` (mana fast path) — never
  hand-rolled in an executor. New ability def fields must be copied in
  `liftInlineAbilities` or they vanish from the lifted template.
- **Enumerate discipline**: untargeted spells must NOT get targeted enumeration
  shapes; combat offers are singles the guard composes. Multi-mode spree combos
  aren't enumerated.
- **Seat-boundary enumeration**: a new choice whose legal answer is a COMPOUND the
  generic soup can't brew (id array / partition / division / bijection / symbol
  string) MUST author `enumerateAnswers`, or the seat is offered zero answers and
  the fuzzer ratchet + `authored-enumerators-sweep` go red (see procedure step 5).
  A missing/lying `answerShape` fails the conformance suite instead. Don't cheat
  with a fake enumeration — every answer must pass `validateAnswer`.
- **New player-facing ACTION type ⇒ client claim** (distinct from a new choice
  template): a brand-new ACTION type needs a client gesture-claim or it rides the
  generic fallback layer. The guard `client/e2e/action-coverage.ts` fails on an
  enumerable type that is NEITHER claimed NOR acknowledged fallback-only. Client is
  another agent's domain — flag the new type, don't edit `client/`.
- **Goldens are the safety net, not an obstacle.** A new opt-in seam should be
  INERT on the golden decks (gate it) → goldens byte-unchanged is the signal it's
  isolated. If they shift unexpectedly, you coupled something you shouldn't have.
- **Totality law**: every pending choice needs a satisfiable answer (a decline arm
  or a verified-satisfiable poster) — an unsatisfiable choice under the freeze is a
  hard deadlock.
- **dsl-ref**: DSL modules never import their own `index.ts`; use `dsl-ref.ts`.

## FOUNDATIONS CHECKLIST — use the shared mechanism, never a bespoke clone
(Dogfooding retrospective 2026-07-11, docs/DOGFOOD-RETROSPECTIVE.md: every one
of these had a bespoke reimplementation ship a live bug. Lints catch most —
but reach for the foundation FIRST, not after the lint fails.)

- **Library/zone SEARCH choice** ("search your library for…") →
  `searchAnswerHooks(filterOf)` (utils.ts): ONE filter thunk yields BOTH
  validateAnswer + enumerateAnswers ({cardId} singles + decline). Never
  hand-roll an optional-key validator — the masquerade lint flags the shape.
- **Multi-target cast** ("up to X / any number of / one or two target …") →
  declare `targetArity: { max: n | 'x' | 'any' }` on the def. Offers stay
  singles; the client composes. Grep trap: audit by ARITY (validateTargets
  accepting >1), not by the phrase "up to".
- **Enter-as-copy** (becomeCopyOf) → the THREE-part machinery, all mandatory
  (class lint enforces): `asEntersDecision: true` on the def; EVERY
  resolveChoice arm stamps `asEntersResolved` AFTER becomeCopyOf (it rewrites
  counters wholesale); authored enumerateAnswers + strict validator.
- **"Whenever one or more X…" trigger** → `coalesceBatch: true` and scan
  `payload.coalescedActions` (Ajani/Eorlingas reference). Firing per event
  spams the trigger-order screen even when the effect is idempotent.
- **Choice about hidden-zone cards** → reveal-with-post + conceal-in-
  continuation, AND name the subject ids in the choice params (surveilLand
  reference) — the DECISION_INFO fuzzer arm checks resolvability.
- **Display names**: every ability/trigger/choice that can surface in the UI
  gets a human name (no underscores, self-identifying) — naming lint.
- **New token template** → fetch its art crop (`scripts/audit-token-art.mjs`
  fails on a minted template without `assets/mtg/<id>.jpg`).
- **A fix is DONE when four things exist**: the instance fix, the class
  mechanism (chokepoint if possible), the SIBLING SWEEP (audit by shape, not
  by the reporter's phrasing), and a GUARD that fails on the next bespoke
  sibling. Fixing only the reported card is how batch-3's recurrences happened.

## Batch-orchestration recipe (for a large wave)

The pattern that ran the final-six wave. The orchestrator (you) owns quality; the
agents own throughput.

- **Card units are now independent → PARALLELIZABLE.** Each card owns its own
  `cards/<id>/` directory (`card.ts` + `oracle.json` + `card.test.ts`), so units no
  longer collide on a shared file — fan them out. The one shared touchpoint is
  `cards/index.ts` (the registry assembler): have each agent add its import line, or
  splice those lines yourself between units. Work touching `utils.ts`/`actions.ts`/
  shared mechanics still serializes.
- **One fresh-context `general-purpose` agent per unit.** Give it: the onboarding
  pointers above, the verified oracle text, the exact recipe/design, the
  engine/DSL + no-GA + batched-test constraints, and **"implement + write batched
  tests + run targeted tests + `tsc`; DO NOT commit; DO NOT run the full suite."**
  Tell it to STOP and report if it believes an unauthorized file must change.
- **Integrator protocol** (you, between units): review the diff for rules fidelity
  (oracle match, simultaneity, totality, engine/DSL boundary) — agents reliably
  under-test the *second* path (a delta projection, an edge zone, a Memory-Jar-style
  gap). Then run the FULL suite (goldens are the net), regenerate any intended
  golden shift, and commit the unit yourself.
- **Nail novel seams in a design conversation with the user FIRST**, then delegate
  the routine plumbing. A genuinely delicate/central seam is often better done
  hands-on than split across an agent (the interlocking-clauses judgment call).
- **Close out** the batch: `patterns.md` entries, a `memory/mtg-stack-plan.md`
  decision-log entry (newest-first), ledger rows, one final full-suite run.

## Standing constraints (from user memory / CLAUDE.md)

Faithful to real MTG rules — no simplification or variance. No `src/dsls/grand-archive/`
edits; ask before `src/engine/`. Local commits only unless told otherwise. Prefer the
general/faithful mechanism over the localized YAGNI shortcut.
