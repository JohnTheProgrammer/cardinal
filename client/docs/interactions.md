# Canonical interaction patterns

The shared interaction vocabulary of the client runtime. Every adapter maps
its game's actions onto THESE patterns — an adapter inventing its own gesture
for something on this list is a leak (the UI analog of game logic drifting
into an adapter). Extracted from the patterns that cropped up across the
Hearthstone and MTG adapters; rules set by user decision 2026-07-04.

## Design principles (user rulings)

- **Clicks, not gestures.** Every commitment is a click on a thing plus a
  click on CONFIRM. No drag-release commits, no auto-firing arrows — gesture
  commits cause misclicks and don't generalize.
- **A click on a card is a SELECTION, never a commit.** Commits live on
  explicit confirm buttons.
- **"Activate source" is one click.** For a card in hand that click is:
  click the card (it follows the cursor), then click the play zone to place
  it. Playing a card that then needs targets/modes/choices still starts with
  that same place-into-play-zone click — the follow-up UI opens after.

## The patterns

### 1. Targeted activation
Click source to activate (hand card: click → follows cursor → click play
zone). Legal targets highlight. Click a target to STAGE it (re-click to
unstage; multi-target effects stage several). CONFIRM commits; right-click /
Esc cancels. The engine's offer list drives everything: an offer set whose
payloads differ only in target ids renders as this pattern.

### 2. Immediate activation
Sources whose offer needs no target: the activate click IS the whole
interaction (lands, untargeted spells). No confirm needed — one offer, no
choice to stage. (The one no-confirm exception, deliberately: there is
nothing to mis-stage.)

### 3. Mode picker
One source, several offer groups (kicker vs plain, Choose-One modes, ability
menus). After the activate click, choices pop up FULL-SCREEN — Hearthstone
Druid Choose-One / Arena cast-options style: large option cards centered,
click one to select it, CONFIRM button below. Never a cramped inline popup.

### 4. Select N from a zone
Two sub-UIs by zone kind:
- **Play zone** (attackers, blockers, sacrifice picks): click permanents on
  the battlefield itself to toggle membership, staged members badge/glow,
  CONFIRM when the set is valid. (This is also pattern 7 — compose-a-set is
  select-N-from-play-zone.)
- **Non-play zone** (hand, deck, graveyard reveals — mulligans, discards,
  tutors): full-screen card row, Choose-One style when few; when too many
  cards fit a row, Arena's scrolling-deck UI. Click to toggle selection,
  live "N of M" counter, CONFIRM when count valid.

### 5. Ordering
A drag-and-drop arrangement of the select-from-zone UI: the cards/items are
laid out in a row and dragged into position. **Rightmost = FIRST, leftmost =
LAST.** CONFIRM commits the arrangement. (Triggers going on a stack, scry
piles, bottoming order.)

### 6. Quantity division
Distribute N points among recipients (combat damage assignment): per-recipient
− / + steppers with a live total, CONFIRM enabled at exact spend, plus an
auto-fill default.

### 7. Compose-a-set
= pattern 4, play-zone mode. Named separately because the engine protocol
already assumes it: combat offers are SINGLES (`{attackerIds:[x]}` legal
means x may attack) and the client composes the real declaration.

### 8. Pay-or-decline
"You may pay {2}…" style triggers: the pending effect is shown on the stack
exactly as today, but the priority-pass buttons are REPLACED by
ACCEPT / DECLINE buttons while the decision is open.

## Pattern inventory (where each already appears)

| Pattern | Hearthstone | MTG | GA (expected) |
|---|---|---|---|
| Targeted activation | spells, battlecries, attacks, hero power | cast targets, block staging | targeted attacks/spells |
| Immediate activation | untargeted plays | lands, untargeted casts | materialize, untargeted |
| Mode picker | — (future Choose One) | kicker, ability pickers, Manifold modes | Cleave/Efficiency, additional costs |
| Select N (play zone) | — | attackers, blockers | attackers, blockers, team picks |
| Select N (non-play) | mulligan | London mulligan bottoming, cleanup discard | glimpse/scry piles |
| Ordering | — | trigger order | trigger order (same shared choice) |
| Quantity division | — | combat damage | — |
| Pay-or-decline | — | Spell Stutter pay | optional costs |

## Commit-policy refinement (user ruling, 2026-07-04)

Pattern 1 has two commit policies, chosen per source by the adapter:
- **Deliberate** (stage + CONFIRM): card plays and spell/ability casts —
  costed, irrevocable, worth a beat.
- **Instant** (staging a target IS the commit): HS attacks and hero power —
  confirming every attack wrecked the game's pace. Same `TargetStage`
  machine, one flag (`instantCommit`).

## Status (2026-07-04: both adapters converted)

Shared components: `runtime/interaction.ts` (`TargetStage`) and
`runtime/widgets.ts` (`ConfirmBar`). HS: carry → board-click activation
(position captured) → stage → confirm (cards) / instant (attacks, power).
MTG: casts and targeted abilities stage through the same machine with the
ConfirmBar (spells that may go untargeted confirm as "CAST — NO TARGET");
the mode picker is full-screen select-then-confirm; `order_triggers` is
drag-arrange (rightmost resolves first); Spell Stutter renders as
accept/decline on the right rail with no dim (pattern 8). Combat
composition keeps its dedicated confirm button (same pattern, multi-select).
e2e: `interactions.mjs` (HS), `mtg-interactions.mjs` (MTG picker/stage/order).
Not yet converted: non-play-zone select-N overlays (mulligan/discard/scry)
still use their pre-doc layouts — compliant in spirit (click-select +
confirm), pending the Arena scrolling-deck variant for overflow.

## Pending choices: the two-tier contract (2026-07-04, cube UI work)

MTG pending choices render WITHOUT template-id dispatch wherever possible.
Two tiers, checked in order after the legacy bespoke templates:

1. **Enumerated pick-one** (`MtgChoiceOverlay.renderGeneric`): the engine's
   `enumerateAnswers` surfaces every legal answer as a `SUBMIT_CHOICE` offer
   in `availableActions`; the controller passes them to the overlay via
   `choiceAnswersFor()`. Rendering rule: an offer whose **single value is a
   string that resolves to a visible card** (`findVisibleInstance` — revealed
   library cards resolve too) renders as a clickable card in a scaled grid;
   `null` → "Decline"; booleans/scalars → labeled buttons. This is the
   engine-owned tier: a new pick-one choice needs ZERO client code, only an
   engine-side enumerator (`searchAnswerHooks`, `booleanAnswers`, or bespoke).
   Display convention (to be pinned when `answerShape` moves engine-side):
   entity references are single-key string values; anything else is a scalar.

2. **Compose families** (`choiceFamilies.ts` → `renderOrderedPick`): answers
   the engine can't enumerate (combinatorial: arrange piles, ordered picks)
   get a DATA-ONLY entry in `MTG_CHOICE_FAMILIES` — pool source, pick count
   (`n | 'all' | 'any'`), answer builder, optional whole-answer alternatives
   ("Shuffle instead"). One shared renderer: click cards in the order they
   should sit (numbered badges); the unpicked rest is the other bucket;
   `probe()` gates the submit. This table is the client-side DRAFT of the
   engine's future declarative `answerShape` — when its vocabulary stops
   churning it migrates into the DSL and the table disappears.

Unknown template with no offers and no family entry → the old best-effort
"Confirm (default answer)" fallback (totality law keeps the game unwedged).
e2e: `mtg-choice-enum.mjs` (tier 1, Demonic Tutor), `mtg-choice-arrange.mjs`
(tier 2, Ponder).
