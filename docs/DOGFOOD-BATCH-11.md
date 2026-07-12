# Dogfood batch 11 (2026-07-12)

## G — MTG mulligans back to SEQUENTIAL (CR 103.4) ✅

User learned mulligans go in turn order; batch 8 L's simultaneous reading
reverted FOR MTG ONLY — one line (drop `concurrent: true` from the mulligan
template). The FIFO queue already encodes paper order: P1 declares, P2
declares, re-posted rounds re-queue at the tail. The `concurrent` machinery
STAYS and is now proven against Hearthstone (whose mulligans ARE simultaneous)
in the rewritten `simultaneous-choice.test.ts` (both contracts asserted).
The waiting seat renders `showMulliganWait` — "Opponent is choosing their
opening hand … you decide second" with the seat's own hand fanned for reading —
instead of a dead table.

## H — Sylvan Caryatid tapped for mana while summoning-sick (RULES BUG) ✅

The ACTIVATE_MANA_ABILITY guard already enforced CR 302.6, but
`planManaPayment`'s auto-tap loop only skipped `tapped` sources — paying a
cycling cost happily tapped a fresh Caryatid. Class fix at THE chokepoint:
`manaOptionsFor` now filters a sick creature's {T} options (haste lifts it;
noTap abilities stay; lands exempt), so the guard, the enumerator, the
payment planner, and the client's tap affordances all agree. Guard:
`summoning-sick-mana-abilities.test.ts` (5 angles incl. the cycling hole).
Covers every creature mana producer in the pool at once.

## I — attack-target pips not clickable ✅

Event-phase mismatch: the chip acted on `pointertap` (pointer-UP) while the
whole table acts on `pointerdown` — the parent card's DOWN unstaged the
attacker and destroyed the chip before its own tap resolved. The chip now
acts (and stops propagation) on pointerdown like everything else.

## J — Annihilator 6 rendered one comma-joined button ✅

`emrakul_the_aeons_torn_annihilate` had no family/shape: the server's single
representative combination rendered as one generic button. Now an
`orderedPick` family entry (pick exactly min(6, pool) over YOUR battlefield,
numbered badges + CONFIRM) + a `pickN(['sacrifice'])` answerShape
declaration. `normalizePick` clamps 6 to the pool size.

## K — Channel's pay-life mana UI: how did it exist preemptively? ✅ (answer)

The **Affordance-Completeness law**: the DSL enumerates every legal action
(Channel's lifeCost mana ability is deliberately excluded from auto-payment —
hidden-resource rule — so it MUST surface as an explicit offer), and the law
says every offer must be reachable through a rendered affordance —
`affordance-sweep.test.ts` fails CI naming the card otherwise. CHANNEL_MANA /
CHANNEL_CARD are claimed gestures (claims.ts). The two past misses the user
asked about are both covered by the same system now: Serra Paragon graveyard
play has a dedicated headless guard (`serra-graveyard-play.test.ts`) and the
zone browser derives playability generically from host offers; Ragavan's
opponent-exile impulse is affordance-bearing because `zoneOf` scans BOTH
players' exile piles (batch 9) and the exile chip routes into the same
zone-agnostic cast flow.
