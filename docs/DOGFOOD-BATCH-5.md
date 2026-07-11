# Dogfooding batch 5 (2026-07-11) — COMPLETE (engine suite green, headless 13/13)
A [x] wider spread (row budgets 1240→1460, grid margin 240→140).
B [x] chokepoint: junk boolean pairs dropped, declines deduped ALWAYS; census
  156/239 soup templates; POOL SWEEP test (in-state totality) + NEEDS_PARAMS
  ratchet (33 reviewed param-dependent templates, may only shrink — task #6).
C [x] verb slots reserved (CONFIRM 960 / CANCEL 640 / DECLINE 1280 @ H-56);
  option buttons in their own band above.
D [x] confirm-executes audit: sleight/nemesis/grantTarget/manifold converted to
  stage+CONFIRM (stageCardRow helper + stageForcedTarget on field-picks); all
  other families verified compliant (partition/division/distribute/orderedPick
  have confirms; labeled option arms are single-tap BY DESIGN, now positionally
  distinct).
EXTRA CLASS KILLED: sortableChildren flipped overlay stacking — z0 buttons fell
UNDER fan cards (probe-proven click-eater; hotseat/soup/interactions reds).
STACKING TIERS: cards 0..n < hovered 450 < buttons 500.
KNOWN FLAKE (next session): mtg-interactions scenario 1 — raw-coordinate
pickup/drop under --headless=new opens the cast picker intermittently (1/3
pass, same build; probes pass when tree-driven). Fix = rewrite to tree-walk
driving. Guard owed: "every button wins the hit-test at its own center".
GUARD LANDED (scenario F, decision-render) via pixi's own EventBoundary.
FALSIFICATION CAVEAT (honest): z0-button falsification PASSES in nominal
geometry — post-band-cap, cards and buttons no longer overlap at rest, so the
guard catches GROSS eaters (full-screen layers, misplaced elevations), not
marginal hover-growth overlaps. Partial protection, stated as such.
Scripts updated to staged flows: mtg-choice-soup (tree-walk + CONFIRM).

[ ] open [~] in progress [x] done [>] deferred.

## A. Wider horizontal spread (fan margins)
[ ] Fan rows reserve too much edge padding (~180px/side). Widen the row
    budget: cardRow 1240→1440, fixed-grid availW STAGE_W−240→−160. All
    overlay row surfaces.

## B. Enumeration over-production (design answer + chokepoint tightening)
[ ] Answer WHY the soup over-produces (totality insurance vs deadlock),
    whether exact-enumeration-only is better NOW that guards exist, and
    tighten the chokepoint further: (1) boolean PAIRS where BOTH arms resolve
    as baseline = junk → drop; (2) baseline-equal all-null decline arms dedupe
    to ONE always (not only when real picks exist — boolean templates still
    showed Decline ×N).

## C. Button classes: option buttons vs reserved verbs
[ ] CONFIRM / CANCEL / DECLINE get RESERVED, positionally-distinct slots
    (center-bottom band); option buttons (soup booleans, modes, per-card verbs)
    render in a separate band ABOVE and never occupy the verb slots. Sweep the
    generic branch + searchPick + families.

## D. Confirm-executes audit (Sleight of Hand)
[ ] sleight_of_hand_pick's two-card choice tap-submits with NO confirm. Audit
    EVERY choice family: each either has an explicit commit control or is
    converted to stage(orange)+CONFIRM(green). Confirm is the ONLY executor
    (user directive, 2nd reiteration — make it structural per family).

## Suite-gap ledger
- (fill as diagnosed)
