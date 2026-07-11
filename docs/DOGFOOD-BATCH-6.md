# Dogfooding batch 6 (2026-07-11) — COMPLETE
Engine 4,608/4,608 (goldens unshifted) · headless 13/13 · browser confirm
sweep 25/26 in 689s (under budget); the one red (mtg-polish) was a
contention-timing flake, de-flaked to a state-driven retry and verified
standalone ×2 after 3× standalone green on the same build. New permanent
script: mtg-manual-pay.mjs. D answered + deferred pending user verdict.

[ ] open [~] in progress [x] done [>] deferred.

## A. Fan-row hover-float REGRESSION (mulligan spread) + name the pattern
[x] ROOT CAUSE (regression): batch 4's click-eater fix gated hover-to-front on
    `onTap` in `cardRow` — display-only rows (no-bottom mulligan) lost hover
    along with taps. Sibling: `wirePick`'s null-answer early-return did the
    same to context cards in BOTH grids. FIX: hover is the fan's READING
    mechanic — wired unconditionally; tap stays gated. Safe now because the
    band cap + stacking tiers (buttons 500 > hover 450) killed the original
    hazard. GUARD: e2e/mtg-hotseat.mjs asserts a display-only fan card floats
    (z i→450→i + scale) — red under the old gate.
    VOCABULARY: named in client/CLAUDE.md — the CHOICE OVERLAY with three card
    surfaces: Fan Row / Card Grid / Scroll Grid; hover-to-front codified as
    universal (display-only included).
[x] DEEPER CLASS FOUND while falsifying (the guard's click flaked 4/6 with the
    OLD code too — pre-existing!): pixi v8 render-group transforms sync ONLY
    on render, so a freshly (re)built overlay is HIT-TEST-STALE until the next
    frame — clicks fall through fresh buttons onto the modal backdrop
    (worldTransform (0,0) proven; updateTransform/getBounds do NOT fix it, a
    synchronous render DOES). ≤1 frame for real users (the "click did
    nothing" ghost), SECONDS under SwiftShader first-paint in e2e — likely the
    historic mtg-interactions cast-picker 1/3-pass flake. CHOKEPOINT FIX:
    `core/commitFrame.ts` (one synchronous render) called at every
    interactive-rebuild site: MTG controller update pipeline, MTG openPicker +
    both zone-browser opens, HS pump tail + mulligan.show + shapes.render,
    GA pump tail (cross-game sweep, G4 discipline). FALSIFIED: cold-page
    mulligan click 4/6 missed → 0/8 with the fix; hotseat 3/3 green.

## B. CONFIRM always visible, disabled-until-armed (vocabulary change)
[x] MECHANISM: `verbButton` (stateful enable/gray) added to BOTH button homes —
    games/mtg/choices.ts and ui/shapes/shapeOverlay.ts (generic HS/GA layer).
    CONVERTED (late→always-visible-disabled): stageCardRow (the Sleight class),
    renderSearchPick pool confirm. CONVERTED (toast-only→disabled+toast belt):
    orderedPick (pick window), distribute + shape division (full amount),
    palette ×2 (exact count), franticSearch, ajaniSpare, shape order (fully
    ordered), shape pick-n (window), London-mulligan Keep (N bottomed).
    ALREADY-COMPLIANT (always-valid defaults): order-triggers CONFIRM ORDER,
    assignDamage (prefilled), partition ×2 (default bins), stageForcedTarget
    (staged at open), table openPicker (was the reference). Rule codified in
    client/CLAUDE.md. GUARD: mtg-choice-soup asserts CONFIRM present+DISABLED
    pre-stage and armed post-stage (a synthetic tap on a disabled node is
    rejected as a lie). Verified: soup/enum/polish/hotseat/arrange standalone
    green + headless 13/13.

## C. Full-control cast flow: separate SMART CAST from SMART PRIORITY
[x] FOUR fixes, one flow:
    (1) NO AUTOCAST in manual pay — DSL-level `poolsOnly` on CAST_SPELL
    (planManaPayment skips source collection; guard message names the fix;
    execute mirrors). The held cast is stamped poolsOnly so THE ENGINE is the
    affordability authority (restricted pools/hybrids correct by construction)
    and CAST arms only when probe passes (disabled-until-armed language from
    item B). Goldens unshifted (default path identical).
    (2) MODE-EXIT BUG: setInputEnabled(false) — which fires during EVERY
    update cycle, including the mana tap's own — unconditionally cancelled the
    mode. payMana (the only mode that submits mid-mode) now survives it; this
    was the "tapping a land pulls me out of cast mode" report.
    (3) MODE VISIBILITY: the held cast raises out of the hand row with the
    staged (orange) outline; hand GREEN now means actionable NOW (only in mode
    'none' — the old unconditional glow lied); non-participants dim to 0.55.
    Toast reworded "Manual pay: float {cost} by tapping sources, then CAST".
    (4) TOGGLE SPLIT (user follow-up): SMART CAST (auto-pay) is its own
    persisted dial ('Pay: Auto/Manual' under the mode button); FULL control
    forces manual pay regardless (no autocast there — user decision); smart
    priority + manual pay is now a valid combination.
    VERIFIED end-to-end (browser probe): target confirm → payMana holds the
    cast (stack 0) → mountain tap floats R, mode SURVIVES → CAST commits with
    exactly the user-chosen land tapped. Engine poolsOnly rejection message
    proven pre-float. Full engine suite + browser tier below.

## D. Activated abilities: gate behind CONFIRM? (question — answer first)
[>] USER VERDICT (2026-07-11): current behavior is a good playable experience
    WITH UNDOS — no confirm gate now. The refined map: mana abilities never
    confirm; targeted ABILITIES probably don't need it; targeted SPELLS keep
    their confirm (liked). The REAL open design problem is PREDICTABILITY,
    not confirmation: a single-ability card activates instantly on click
    while a multi-ability card opens a picker, so a green battlefield card
    gives "I don't know what's going to happen next" — the click's
    CONSEQUENCE is invisible before the click. Candidate directions when
    fleshed out (future batch): hover affordance previews (tooltip naming
    what a click will do / listing the abilities), or a consistent
    click-consequence rule per card class. Parked as a NAMED design question,
    not a bug.

## E. Smart priority: Arena-parity stops (post-attackers window)
[x] ROOT CAUSE: the empty-stack branch auto-passed ALL unmarked windows —
    correct for non-combat (the batch-5 castability-stop removal) but wrong
    for DECLARED combat steps, where there is no later window to act before
    blocks/damage (the defaults mark own-combat stops, but marks are
    user-toggleable/persisted — the reporter had none). FIX (mechanism +
    declaration): `reactivePhases` on PriorityControl — an empty-stack window
    in a declared combat step holds whenever hasReactivePlay() (affordable
    instant/flash or non-mana ability; MANA-ONLY SWEEPS ON — the user's
    caveat). MTG declares combat_attackers/blockers/damage; GA declares none
    (its combat decisions ride pending choices — cross-game check done).
    PASS-TURN still sweeps these (explicit "to end of turn"). GUARD:
    priority-stop.test.ts updated to the new contract + 7 new cases (30
    total, incl. the exact reporter scenario: unmarked own combat_attackers +
    trick ⇒ HOLD). CONTRACT DOCUMENTED: client/CLAUDE.md "The smart-priority
    contract" — the full decision table + named Arena deviations; future
    "works differently than I expect" reports check against it and any change
    must update table+tests together.

## Checkpoint findings (first tier run 21/26 → fixes → confirm sweep)
- commitFrame in the PER-UPDATE pipeline doubled SwiftShader render work —
  long games forced thousands of frames the ticker would coalesce
  (cube-smoke blew its 480s ceiling; everything ~20% slower; three timing
  reds were collateral). SCOPED to modal (re)builds only: MTG showChoice
  branch, pickers, browsers, HS/GA drain tails (once per drain). Lesson
  encoded in core/commitFrame.ts's doc: per-TRANSITION, never per-update.
- decision-render "inert" guards read eventMode; batch 6 A made hover
  universal by design, so INERT now means NOT TAPPABLE — the guard checks
  `cursor === 'pointer'` (what wirePick actually grants per answer).

## Suite-gap ledger
- A (hover): no suite asserted HOVER behavior anywhere — every guard drove
  clicks. Hover is now a first-class assertion (hotseat guard).
- A-deep (stale hit-test): scripts either tree-walk-EMIT (bypassing hit
  testing entirely) or click after lucky render timing; the one hit-test
  guard (scenario F) force-updated transforms via getBounds first, masking
  the staleness. commitFrame makes hit-tests deterministic at the product
  level, so timing luck is out of the equation.
- B (late confirm): no guard ever asserted PRE-selection UI state — all
  drove the happy path (select → confirm). The soup guard now asserts the
  pre-stage state explicitly.
- C (manual pay): the fullControl/payMana flow had ZERO e2e coverage (the
  only forcedFull script, hotseat, exercises just mulligans). NEW:
  e2e/mtg-manual-pay.mjs (3-stage proof incl. the mode-exit bug and the
  engine's poolsOnly refusal).
- E (priority): priority-stop.test.ts existed but PINNED the implementation,
  not the intent — two cases asserted the auto-pass bug as correct. The
  CLAUDE.md contract is now the intent-reference; tests cite it.
