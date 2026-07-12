# Dogfooding batch 9 (2026-07-11) — COMPLETE
Engine 4,612/4,612 (new: impulse-cross-pile + free-activation lint; wire
golden regenerated for `undoable`, audited diff = the one field) · headless
14/14 · browser tier 26/26 in 661s.

[ ] open [~] in progress [x] done [>] deferred.

## A. Simultaneous mulligans: one seat's answer resets the other's overlay
[x] The engine only re-posts the MULLIGANING player's next round (verified) —
    the wipe was client-side: any update-driven overlay rebuild cleared the
    in-progress selection. CLASS FIX: selections persist PER CHOICE ID across
    rebuilds (restored when the same choice re-renders; pruned when the choice
    leaves pending) — covers opponent answers landing, resyncs, reconnects.

## B. Battlefield bands: tapped lands hang off bottom, creatures off top
[x] Rows and bands lived in TWO FILES and diverged twice (batch 4, batch 8).
    ONE SOURCE now: ui/v2/grid.ts derives BF_ROWS from the field bands
    (sprite-half insets, middle row halves the remainder); table imports it.
    Bands enlarged (opp h418, own h434 — the hand gave up the slack); every
    sprite edge now sits inside its band by construction.

## C. Bristly Bill counter didn't hit a TRANSFORMED incubate token
[~] USER CORRECTION (2026-07-12): the token HAD hatched ({2}, transformed to
    the 0/0 Phyrexian creature) — so this IS a claimed real bug. CANNOT
    REPRODUCE on current code: the full flow (hatch → transform preserves
    counters + creature types → landfall → aim posts → the transformed token
    IS offered → targeting it accepted → counter lands 2→3) passes engine-
    side, and the client path is the generic grid drawing engine offers
    directly. LOCKED as a regression test (bristly_bill card.test.ts,
    TRANSFORMED-token case). USER FOLLOW-UP (07-12): the token WAS among the
    choices, was clicked, the choice resolved, and NO creature got a counter
    — this exonerates enumeration and indicts the STAMP→RESOLVE handoff
    (aim's resolveChoice stamps `targets` onto the pending grow ability via
    stampTriggerTargets; a missed stamp makes grow fizzle SILENTLY by
    design). Clean path is test-locked; the divergence needs their exact
    state. CAPTURE INSTRUCTION (works today, remote included): when it
    recurs, open the browser console and run
    `copy(window.__game.debugDump())` — the seat's full action/update
    history, replayable. Paste it into the next batch.

## D. Attachment pile: hover shows (1/2) not (1/3)
[x] Hover on ANY pile member now resolves the pile ROOT and inspects the
    WHOLE pile host-first (it used to show [attachment, host] and drop the
    sibling attachments). [~] The "not anchored on the host" half needs a
    repro (the offsets anchor on the host's DESTINATION by design) — if it
    recurs, note which card pair and whether the host had just changed rows.

## E. Urza's Bauble look: inform both players + the artless modal
[x] (1) The hand's owner physically shows the card in paper — the reveal is
    now revealed to EXACTLY the two involved players — activator + hand owner
    (user-corrected from 'all' on 2026-07-12: multiplayer bystanders learn
    nothing; identical in 2p). Mishra's LIBRARY peek stays activator-only. The
    batch-8 log line then renders for every viewer. (2) THE ARTLESS MODAL:
    the family dispatch branch never called the context-card resolver — only
    the generic branch did; button-only families (fixed/name/palette) now
    render the params-named cards, so the acknowledge modal SHOWS the
    revealed card face.

## F. WINNER GOT THE DEFEAT SCREEN (P2 won, saw defeat)
[x] Exactly the suspected class: `winner === 'player_1'` hardcoded at the
    game-over overlay — correct only for seat-1 viewers. Swept to
    perspective-relative in BOTH sites (MTG controller + GA adapter; HS
    already used its HUMAN const correctly).

## G. Emrakul graveyard-shuffle clickable as an ACTIVATED ability
[x] The trigger-minted `shuffle_home` ability lacked `activated: false` (the
    established flag) — the battlefield enumerator offered it as a FREE
    click-to-shuffle. Flag added + CLASS LINT: every cost-free ability must
    carry a cost marker or declare `activated: false` (the lint discovered
    the real cost vocabulary — costComponents — and Emrakul was the ONLY
    true offender).

## H. Partial planeswalker attacks: degraded or unintuitive?
[x] NOT degraded — the mechanism is intact and untouched since it shipped:
    stage an attacker (click it) and, when the defender controls a
    planeswalker, a "→ Player" pill appears ON that attacker; tapping the
    pill cycles that one attacker's target (Player → each PW); the "Aim all"
    rail button bulk-cycles every staged attacker. VERDICT: a discoverability
    problem — the pill doesn't announce itself. Filed with the parked
    predictability design thread (batch 6 D family).

## I. Treasure token is a dinosaur
[x] The def was correct — Scryfall's `named?exact=Treasure` resolved to the
    JURASSIC WORLD print. Fetch script now PINS ambiguous token names to a
    set (Treasure→txln) with an explicit token-art list; refetched — a
    proper Ixalan hoard (visually verified).

## J. Ragavan's exiled cards not playable
[x] ROOT CAUSE: the loot sits in the VICTIM'S exile pile (playable-by stamp
    on the card), but impulsePlayableCard + the cast enumerator scanned only
    the caster's OWN pile — every cross-pile impulse was unplayable. Both now
    scan ALL piles; the permission counter is the authority. GUARD:
    impulse-cross-pile.test.ts (offered + castable from the opponent's pile).

## K. Takeback button should say UNDO when the undo is free
[x] SeatUpdate now carries `undoable` (the session's canLocalUndo verdict,
    computed per seat per update); the session bar relabels the slot
    UNDO ⇄ REQUEST TAKEBACK live. Wire-contract golden regenerated — audited
    diff is exactly the new field. Rides the server automatically (it relays
    session events verbatim).

## L. Stack-target visibility: all zones + the Arena question
[x] Extended: a stack object targeted by the TOP of stack outlines
    orange-red IN the stack cascade (counterspell case); a graveyard/exile
    target lights its ZONE CHIP with the targeted stroke (opening the chip
    shows the card). GUARD: decision-render scenario H extended (stack-object
    case + battlefield-stays-unmarked). ARENA'S ANSWER (for reference):
    persistent target reticles on visible targets + arrows drawn from a stack
    item to its targets on hover/selection, and zone widgets highlight for
    off-board targets — our outline + chip-glow approach mirrors it without
    the arrow (the arrow remains available design space if outlines prove
    insufficient in play).

## Suite-gap ledger
- F: NOTHING drives a game to completion from the NON-seat-1 perspective —
  every full-game script watches player_1. The class (perspective-relative vs
  seat-relative comparisons) is grep-visible now; a P2-perspective fullgame
  variant would guard it structurally (noted for the tier when budget allows).
- G: enumeration conformance verified answerability, not INTENT — nothing
  asked "should this ability be offerable at all?" The free-activation lint
  now encodes intent (cost or explicit opt-out).
- J: the affordance suite rigs single-card scenarios in the caster's OWN
  zones — cross-pile permissions had no coverage shape. The new engine test
  covers the class.
- A: no suite exercises IN-PROGRESS UI state across updates (selections,
  half-built answers). The per-choice persistence makes the class structural
  rather than per-surface; a browser guard for "selection survives an
  unrelated update" is noted as future work.
