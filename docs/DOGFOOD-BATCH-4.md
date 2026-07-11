# Dogfooding batch 4 (2026-07-11) — COMPLETE (engine 4593/4593, headless 13/13, browser scripts green)

Per /dogfood-batch: classes not instances; sibling audit by shape; guard per
fix; sequential. [ ] open [~] in progress [x] done [>] deferred.

## A. Z-ORDER REGRESSION (mine — G4 side effect; FIX FIRST)
[x] DONE: hypothesis confirmed — G4 elevated the whole InfoColumn. Fix:
    InfoColumn.mountControlsAbove(parent, z) re-parents ONLY the session
    controls strip (world-position preserved); card-info/log stay at table
    depth. All three games rewired through the one method.

## B. Row-overlap fan — [x] DONE (3rd attempt, landed)
    cardRow + fixed grid: HEIGHT sizes the cards, WIDTH pressure fans (gap
    floor 28% of card width), hover floats to front (fan zIndex + restore).
    TWO regressions caught during verification and fixed at class level:
    (1) display-only rows must stay pointer-transparent (an eventMode'd card
    over a button EATS its clicks); (2) tappable rows CAP scale so they never
    intrude into the button band (~y 906) — the oversized mulligan fan killed
    the KEEP button (hotseat red) AND mtg-interactions' flow; both green after
    the band cap. LESSON for the ledger: interactive-layer changes need a
    click-reachability check on overlapping bands.

## C. Choice buttons: junk arms + confirm discipline (Stoneforge)
[x] DONE. It was the DROP ability (put Equipment from hand), not the search:
    the disease's 4TH sighting (optional-key validator, no enumeration →
    soup). Fixes at three altitudes: (1) drop got authored enumerateAnswers;
    (2) CHOKEPOINT: the soup now suppresses junk arms whenever a template has
    REAL picks (id answers escaping the baseline) — one canonical decline
    survives; boolean templates keep their arms (Stoneforge-class junk gone
    pool-wide); (3) staging generalized: ANY single-id-key pick (card/cardId/
    any key) stages + green CONFIRM — the confirmation executes, never the
    target select (user directive, structural).

## D. Table layout
[x] DONE: row pitch 125→140 (sprites are 118 tall — the "hint of overlap"
    was real; bands still fit their 400px fields), battlefield row width
    +40px (margin 80→40), hand span 900→1020.

## E. Smart priority: auto-pass after stacking
[x] DONE (priorityControl.ts): with a live stack whose TOP is YOUR OWN
    object, smart mode auto-passes; an OPPONENT's spell still holds you when
    you can respond (protect-your-creature stop intact). Holding to chain =
    full control. Pure client — controller counter already on every stack
    object.

## Suite-gap ledger
- A: no guard asserts modal stacking order (what may render above a choice
  overlay). Candidate: decision-render check that, with a choice up, no
  non-overlay element intersects the dialog band. Deferred — the strip-only
  method makes the class structural for now.
- B (the big one): NO CLICK-REACHABILITY GUARD — two scripts went red because
  interactive cards covered buttons; nothing asserts "every rendered button is
  topmost at its own center". Candidate guard: in decision-render, for each
  overlay button, hit-test its center and assert the button (not a card) wins.
  Worth adding next batch — this class has now bitten twice (session bar over
  modals, fan over buttons).
- C: the masquerade lint checks whole-template inexpressibility; the junk-arm
  case (expressible template + noise arms) needed the chokepoint. The soup
  suppression IS the guard now (structural).
- E: design change, not a bug — no guard owed.
