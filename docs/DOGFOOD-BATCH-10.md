# Dogfood batch 10 (2026-07-12) — remote play, WURG Landfall vs Red Aggro

User instruction standing from batch 9: resolve systemically, never just the
instance. Every item below records the CLASS fix and its guard.

## E — Bristly Bill phantom +1/+1 (game state supplied) — ROOT CAUSE FOUND ✅

**Report.** "After playing an Ancient Tomb and targeting Bristly Bill for
+1/+1, he did not get the counter." Game state attached (the batch 9 C
mystery, now reproducible).

**Root cause — NOT a stamp bug.** Bill was wearing his own Lightning Greaves
(`attachedTo: player_1_main_card_16` in the supplied state). Greaves grant
**shroud**; a shrouded creature is an illegal target for ANYONE, including its
controller. The aim choice offered Bill anyway (choice-time validation never
ran CR 115), the target stamped fine, and RESOLVE_TOP_OF_STACK's legality
re-check correctly **fizzled** the ability — **silently**. Batch 9's
transformed-token case was almost certainly the same class.

**Class gaps + fixes (engine DSL + client):**
1. **Aim choices never enforced CR 115** (shroud/hexproof/protection were
   checked at CAST_SPELL / ACTIVATE_ABILITY / resolution — not at SUBMIT_CHOICE).
   Fix: `targeted: true` on the choice def (`MtgChoiceDef`);
   `liftInlineChoices` layers `targetingRestrictionError` over
   `validateAnswer` at that ONE chokepoint. 21 templates flagged (census by
   lint); `jailPickChoice` builder flagged once for its 3 clients.
   Guard: `stamp-family-targeting-lint.test.ts` — membership detected
   mechanically (stampTriggerTargets' loud no-pending throw), every
   stamp-family template must reject a shrouded target.
2. **Fizzles were invisible.** Fix: RESOLVE_TOP_OF_STACK's fizzle branch now
   emits semantic `STACK_FIZZLED` {entityId, templateId, name, controllerId,
   targets, reason}; client `logFormat.ts` renders "X fizzles — 'Y' has shroud
   and can't be targeted." Guard: bristly_bill card.test.ts (aim rejects
   shrouded Bill + fizzle emits the event, 8/8).

Client side effect: probeChoiceAnswer now greys/excludes shrouded creatures in
aim modals automatically (validateAnswer is the client's probe authority).

## A — Layout: hand poking over its band; unequal battlefields — DERIVED MATH ✅

**Why micro-adjustments kept happening (user question):** the bands and the
sprite rows were independent hand-tuned pixel constants in two files; every
resize fixed one surface and silently invalidated another (batch 4, 8, 9 pitch
bugs; batch 10's hand). There was no model — only numbers.

**Fix: the geometry is now SOLVED, not tuned** (`ui/v2/grid.ts` + `table.ts`):
- column budget 1048 = 1080 − 2×16; hand = 172 (one 210-tall card × derived
  scale (h−16)/210 ≈ 0.743 + 8px insets); gaps 16 (seam) + 8 (field→hand);
  **fields = (1048−16−8−172)/2 = 426 each — equal by construction**.
- hand rest y = band center (was hardcoded 960 from a pre-batch-9 layout —
  the "peeking" bug); fan pitch = min(112, (bandW − cardW×scale)/(n−1)) so a
  wide hand can never overflow the column (old constant 1020 could).
- battlefield row pitch = PERM_TAPPED_W (118) + 6 air: every card in a row can
  be TAPPED with zero overlap up to ⌊1000/124⌋ = 8 slots; beyond that the
  deliberate fan compression takes over. Row centers stay derived from the
  bands (BF_ROWS, batch 9).

## B — Mountaincycling showed no library; landcycling art fallback — CLASS ✅

**Zero-find search:** the search-pick picker family was detected by its legal
card arms; with NO match (no Mountains left) only the decline button rendered —
the player couldn't verify the miss. The engine had revealed all 31 cards.
Fix: a lone `{cardId: null}` decline arm now identifies the family; the whole
revealed pool renders (all dulled/inert) with hint "No matching cards in your
library — this is everything; DECLINE shuffles it back." Pool owner falls back
to the chooser when there are no picks.

**Search source art (26 searchAnswerHooks templates):** no search poster passed
`source`, so pickers/stack sprites had no face to wear. Fixes:
- Convention (documented on `postLibrarySearch`): every search poster passes
  `source: <searching card id>` in params — all 25 postLibrarySearch sites +
  cycling_search updated (ability sites pass their `counters.source`, spell
  sites pass their own card id; both stay resolvable in the chooser's view, so
  the seat-fuzzer VISIBILITY invariant covers the class).
- Client `pseudoPresentation`: SYSTEM ability templates (`types: ['ability']`
  with no base card — cycling_search, fetch_land_search…) now count as
  pseudos, so the stack sprite borrows the source card's art.

## C — Attachment renders ON TOP of host after battlefield reflow ✅

Root cause: `dressPermanent` adds affordance z-tiers (+20 selectable / +30
stack-targeted / +40 staged) over a cached per-sprite base, but the pile pass
wrote raw `zIndex` (host 10, attachment 10−k). An attachment that is itself
actionable (Lightning Greaves' equip is green) got 9+20 = 29 > host 10 on
every re-dress. Fix: the pile pass owns the BASE (host 100, attachment
100−50k — spacing wider than the largest tier) and re-dresses the host;
placeLine resets row bases each sync so a dissolved pile's host doesn't keep
its pile base.

## D — Manual pay: "floated mana stays" toast after a successful CAST ✅

`commitPayMana` reused `cancelMode()` for teardown BEFORE the engine spent the
pool, so the batch 8 cancel toast fired on success. `cancelMode(committing)`
suppresses it on the commit path; genuine cancels keep the toast.

## F — follow-up (user question): is `{cardId: null}` too generic a shape? ✅

It was. The audit existed at two layers (protocol closed shape vocabulary +
TOTALITY/HONESTY conformance; client widget-registry exhaustiveness guard) but
searches were declared as the generic `enumerable` marker, so the client's
search picker DUCK-TYPED on the raw `cardId` answer key — exactly the
collision risk asked about. Fixes:
- **Protocol v2**: first-class `find` shape (search a revealed zone or fail
  to find) — search-and-choose is a distinct UI pattern and now a distinct
  declaration.
- `searchAnswerHooks` stamps `{kind:'find', key:'cardId', pool:'deck'}` on all
  ~24 search templates at one chokepoint.
- Client keys the search-pool widget on the DECLARED shape (duck-typing
  demoted to a fallback for undeclared pickers); generic ShapeOverlay gained a
  `find` floor (offers list) so GA/HS stay covered.
- **NEW audit — `answer-key-distinctness-lint.test.ts`**: (1) RESERVATION — no
  non-`find` template may enumerate a `cardId`-keyed answer; (2) KEY HONESTY —
  every `find` template declares and enumerates only `cardId`. This is the
  "shapes are distinct / UI maps cleanly" guarantee, mechanical.

## Suite-gap notes

- The stamp-family lint is the new census keeper: a future aim choice without
  `targeted: true` fails pool-wide.
- Wire goldens re-checked after the `source` params (choice counters changed
  shape for search templates).
