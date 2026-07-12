# Dogfooding batch 8 (2026-07-11) — COMPLETE
Closing tier 26/26 in 632s · headless 14/14 (new simultaneous-choice proof) ·
priority proofs green. No engine changes this batch (client + docs only).

[ ] open [~] in progress [x] done [>] deferred.

## A. Unified reveal UI (logs) + log-consistency contract
[x] LOGS are the unified reveal surface (user direction; the reveal zone
    stays minimal). NEW LINES: REVEAL_ENTITY → "Revealed to P1: <name>
    (player_2's hand)" with WHO/WHERE via `whereIs`; LIBRARY_SEARCHED names
    the find when visible (covers landcycling); LIFE CHANGES always log
    (loses/gains N — reads only the ll-marked applied twin). CONTRACT
    codified in client/CLAUDE.md ("The game-log contract"): the ALWAYS list +
    never-list; an ALWAYS event with no line is a bug; new mechanics slot in.
    Bauble answer: those looks render via the acknowledge-choice modal AND
    now land in the log via the reveal line. Deeper zone-accuracy bookkeeping
    deferred by user ("more than this client needs").

## B+C+D. Verb-slot unification across ALL choice-modal patterns
[x] THE SLOT LAW enforced everywhere: class constants (VERB_Y=H-56,
    CONFIRM=960/CANCEL=640/DECLINE=1280, OPTION_BAND=H-110) + static
    verbSlotX resolver; 24 placements swept across choices.ts (mulligan,
    discard, forced-target, manifold, assign-damage, orderedPick, partition,
    distribute, palette [Undo→CANCEL slot], name-it, frantic, ajani, ORDER,
    pay_or_counter, renderButtons→verb/option split), shapeOverlay (7 verb
    sites → H-56), and table.openPicker (the reported chosen-one overlap:
    ±130 @ H/2+160 → the reserved slots). 4 e2e scripts moved off the old
    coordinates. renderButtons' mid-stage row (the Sleight overlap) now
    routes verbs to slots + arms to the band.

## E. Search UI affordance language: valid = green, invalid ≠ greyed
[x] Context/non-selectable cards render FULL-FACE (alpha 1) in both grids —
    dull means SPENT, which these aren't; inert-ness = no green outline + no
    pointer cursor. Selectable non-pool picks now wear the GREEN outline
    (pool picks already did). decision-render guard updated to pin the NEW
    language (alpha === 1 + not tappable).

## F. Battlefield spacing: attachment stacks spill into opponent rows
[x] Row pitch 140→150 (rows 75..825) + FLATTER attachment peek (x k*22,
    y k*-16, was 14/-26): a 2-pile host now kisses (434 vs 434) instead of
    crossing the seam; 3+ piles may still touch (rare — noted for a future
    battlefield-zoom pass).

## G. Rename the priority mode button
[x] 'Priority: Smart' / 'Priority: Full Control'.

## H. Manual-pay toast wording
[x] Mode-enter toast → 'Manual pay'; dial toggle toasts → 'Auto pay' /
    'Manual pay'.

## I. Manual-pay mode sweep
[x] (1) Hover dropped the lifted card home — the hand hover raise/lower
    guarded `staging` but not `paying`; both handlers now skip the held cast.
    (2) The staged outline was already applied; the hover clobber (z reset)
    made it look lost — fixed by (1).
    (3) Cancel left the hand dimmed/unclickable — the mode-dim lives in
    syncHand and cancelMode never re-laid it; cancel now re-syncs for BOTH
    hand-owning modes (staging + paying).
    (4) Lands staying tapped is rules-correct (floated mana persists) but was
    SILENT — cancel now toasts 'Cast cancelled — floated mana stays in your
    pool'; the pool is already visible as panel orbs.
    (5) Audit: choice-posting mid-pay, rejection path, Esc, re-cast with
    floats, remote probe — all sound.

## J. Still pressing "resolve" after casting with smart priority on
[x] The user was RIGHT and it was neither a separate change nor a miss —
    batch 4 implemented own-top auto-pass, but MAIN1/MAIN2 ARE DEFAULT MARKED
    STOPS and "a marked stop always holds" sat ABOVE the rule, making it
    unreachable exactly where most casts happen. FIX: your own fresh
    top-of-stack now outranks the marked stop (the mark did its job when the
    EMPTY window opened; the cast is its outcome). An opponent's object at
    your marked stop still holds. PROOF: browser probe went stuck-forever →
    resolved-in-300ms with zero presses; priority-stop +1 case.

## K. Targeting non-top cards of a battlefield attachment pile
[x] ANSWERED — yes, by mechanism, since batch 7 F: in target mode the dress
    pass elevates LEGAL targets +20 relative to build z, so a targetable
    attachment (build z 10-k) rises ABOVE its host (10) and is fully
    clickable; its green outline marks it. When host AND attachment are both
    legal, both elevate and the attachment's peek sliver (22px/16px since
    batch 8 F) stays clickable; hover-to-front + the zone browser cover the
    rest. No change needed.

## L. Simultaneous mulligans (added mid-batch)
[x] The ENGINE was already fully simultaneous (both openers posted at once,
    answers accepted in ANY order, offers enumerated for both seats — probe-
    proven); the CLIENT rendered only the FIFO head, making the second seat
    wait. FIX (contract-driven): `renderableChoiceFor` — render the
    perspective's own first pending choice THE HOST OFFERS ANSWERS FOR, head
    as fallback; wired into the render pipeline, the hotkey guards, and
    probeChoiceAnswer (which would have mis-probed the head's id for our
    overlay's answer). GUARD: e2e/simultaneous-choice.test.ts (headless) —
    P2 renders its OWN mulligan while P1's is head. Generic beyond mulligans:
    ANY simultaneously-posted choices now render per-seat.

## M. Stack-target visibility for the RECEIVER (added mid-batch)
[x] The affordance language already meant ORANGE-RED = targeted; the receiver
    just never got it painted. `stackTargetIds()` (top-of-stack's
    counters.targets) now drives the dress pass for BOTH seats: targeted
    permanents wear the orange-red outline + a z tier between selectable and
    staged (staged 40 > targeted 30 > selectable 20); targeted PLAYERS light
    their panel glow. Suppressed while a staging mode is active so it never
    fights staging visuals. V1 scope: battlefield + players (a stack object
    targeting another STACK object isn't painted yet — noted). GUARD:
    decision-render scenario H — the receiver's view paints exactly the
    targeted permanent.

## Suite-gap ledger
- B+C+D: no guard asserts the slot law; scenario F (hit-test) covers
  clickability, not POSITION consistency. The class constants + verbSlotX are
  now the single source; a layout lint over renderers would be the full
  guard (noted, not built — the constants make drift grep-visible).
- J: priority-stop existed but no case combined "own top" WITH "marked
  phase" — the two rules' PRECEDENCE was untested and wrong for a year of
  batches. Case added; lesson: test rule INTERACTIONS, not just rules.
- J (second lesson): mtg-cast-dialog scenario B silently DEPENDED on the
  buggy hold (its bait bolt only sat on the stack because of it) — a test
  encoding a bug as a fixture. It now opts into full control explicitly.
- L: no suite drove TWO CLIENTS simultaneously (the affordance suite is
  single-seat local); the headless helper test covers the selection logic,
  and the remote-affordance gap remains the named open suite gap (batch 7).
- CHECKPOINT CLASS FIND (page-freeze waits): under 4-way SwiftShader
  contention a page's MAIN THREAD can freeze 10s+ — no waitForFunction
  polling mode survives that (interval polling included; measured with a
  post-timeout dump showing the predicate already true). Post-action gates
  need 30s windows; the runner's silence watchdog owns real hangs. RAF-based
  default polling ALSO starves independently — `{ polling: 250 }` is now the
  documented standing rule (client CLAUDE.md).
- J (third lesson, checkpoint finding): the fix made `stack === 1` TRANSIENT
  (own cast auto-resolves in ~300ms) — three scripts' waits polled for that
  exact instant and went tier-red/standalone-green under slow contention
  frames. All three now accept the DOWNSTREAM outcome as equal evidence
  (search posted / target damaged). Rule of thumb encoded: never wait for a
  state the fix's whole point is to make brief. Also: mtg-cast-dialog's FoW
  scenario silently DEPENDED on the old buggy hold for its bait bolt — it
  now opts into full control explicitly; and the zenith X-pick was the last
  raw-coordinate click in that flow, now label-driven.
