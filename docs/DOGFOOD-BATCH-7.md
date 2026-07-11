# Dogfooding batch 7 (2026-07-11) — remote-play (VPS) session — COMPLETE
(User note: several earlier batches also came from LAN/VPS sessions.)
Engine 4,609/4,609 (wire-contract golden regenerated: +2 template rows, the
exact intended diff) · headless 13/13 · priority proofs 33/33 · browser tier
26/26 in 664s. NOTE: cube-smoke 437s vs its 480s ceiling — the in-page batching
helped less under contention than solo (engine steps dominate); headroom is
thin, trim further if it grazes again.

[ ] open [~] in progress [x] done [>] deferred.

## A. Auto-pay fully independent of priority mode
[x] `manualCast = !smartCast` — the pay dial ALONE decides payment in every
    priority mode (dead `fullControl` mirror removed). CLAUDE.md updated.

## B. Settings vs actions: move the toggles out of the action rail
[x] Mode + Pay dials moved to a bottom-aligned SETTINGS cluster (STAGE_H-76 /
    -36) apart from the action verbs. UI language codified in CLAUDE.md:
    "controls are verbs, settings are dials".

## C. Status icons clash horizontally
[x] ROOT CAUSE: badges render as ONE concatenated string — emoji glyphs
    (☁/⚔/🛡) overflow their advance width next to ASCII ('z☁' collides).
    FIX: space-joined — one line, covers every badge combination.

## D+E. Couldn't flash Snapcaster vs an opponent's Cauldron activation
[x] RESOLVED — reporter confirmed the mana was likely missing: Snapcaster
    needs {1}{U}, and an unaffordable cast is correctly NOT offered (offers
    are guard-filtered on payability), so no glow and no cast. The engine's
    behavior was right. HISTORY: first misdiagnosed as "own activation
    auto-passed the window" — an ownTopHolds refinement was built on that
    premise and FULLY REVERTED on the user's correction. KEPT (cheap, lock
    true canonical behavior, unrelated to the phantom bug):
    flash-response-window.test.ts (the engine offers a flash cast in an
    opponent-ability response window when mana IS open) and the
    priority-stop case "opponent ability + response in hand holds".
    UX SEED (same family as batch 6 D's predictability question): silent
    unaffordability — a card that isn't offered gives ZERO explanation, and
    it confused the game's own developer mid-game. A "why can't I play
    this?" affordance (e.g. hover shows 'needs {1}{U}') is a candidate for
    the parked predictability design work.
## D. Smart pass auto-passing own additions
[x] Not a regression — confirmed intended batch-4 E behavior (your own fresh
    top-of-stack auto-passes; holding to chain is FULL control's job). The
    toggle split didn't change priority logic; contract unchanged.

## F. Multi-target staging: orange outline under green (Pest Infestation)
[x] TWO bugs: (1) dressPermanent read `stage.stagedOne` (SINGULAR) — every
    pick after the first lost its orange entirely; now membership in the whole
    staged set. (2) No z separation — battlefield rows overlap slightly, so a
    later sibling's green painted OVER staged orange; dress now elevates
    staged(+40) > selectable(+20) > rest, RELATIVE to build z (attachment tuck
    ordering survives inside tiers).

## G. Urza's Bauble: look-at UI + delayed trigger presentation
[x] THREE bugs + a sibling: (1) INVISIBLE LOOK — reveal+conceal fired in the
    SAME batch (the code comment documented the hole); converted to the
    decision-information pattern: reveal with the post, ACKNOWLEDGE choice
    holds the look open (params name the card → VISIBILITY invariant + client
    contextCards render the face), conceal in the continuation. SIBLING:
    Mishra's Bauble had the identical invisible deck-top look — both converted
    (choice key 'look' there; 'peek' collides with its ability key — abilities
    and choices share a namespace). (2) The delayed draw DID fire — via a
    BORROWED mishras_bauble template id (load-bearing for routing, wrong face
    on the stack trigger): urzas now owns its trigger def + row template, and
    BOTH handlers filter rows per-template (cross-consumption on mixed boards
    was latent). (3) sourceInstanceId is the controller anchor by design —
    documented. Client: 'fixed' family entries for both acknowledge templates.
    GUARDS: both card.test.ts suites assert the full decision-info contract
    (choice names card, reveal held open, concealed after ack) + a
    CROSS-TEMPLATE mixed-board case; 10/10 green.

## Suite-gap ledger
- C (badge clash): purely visual glyph metrics — no suite ASSERTS text
  non-overlap; layout-audit checks containers, not glyph advances. Accepted
  gap (visual-only, one-line class fix); a screenshot-diff tier would catch
  this class but isn't worth its flake budget today.
- D+E (own-ability window): priority-stop.test existed but had NO own-top
  cases at all — the synthetic stack items didn't even carry a controller
  (topOurs was accidentally always false in tests). The harness now models
  controller + entityId per stack object; 4 own-top cases added.
- F (stagedOne): no multi-target STAGING dress test exists — decision-render
  asserts overlay dressing, not battlefield dress mid-stage. Gap noted; the
  fix is data-shape (staged set membership), locked by reading the code the
  singular accessor now has one caller (confirm arrow aim).
- G (invisible look): the conformance suites verify ENUMERABILITY and shape,
  not "does the client get a MOMENT to show the reveal" — the same-batch
  reveal+conceal passed every suite while showing nothing. The
  decision-information convention (reveal with the post) now has both baubles
  as reference clients; the card tests assert the reveal window explicitly.
  Cards whose look rides a CHOICE were already safe (Opt/surveil pattern) —
  the class is "looks WITHOUT a decision window"; both known instances fixed.
