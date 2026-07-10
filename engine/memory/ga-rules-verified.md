---
name: ga-rules-verified
description: Grand Archive ruleset verified against official CR; the surprises that corrected the plan's assumptions
metadata:
  type: project
---

Grand Archive's rules were verified 2026-07-02 against the official
Comprehensive Rules v1.1.1 (`rules.gatcg.com`) before Wave 0. Full writeup with
citations is `docs/ga-rules-verified.md` (the rules-of-play source of truth;
`docs/ga-oracle-texts.md` remains the card-text source of truth). It **wins over
`docs/grand-archive-plan.md`**, which encoded pre-verification guesses.

The three findings that corrected the plan:
- **No mulligan.** GA has no mulligan/redraw at all — the opening hand is
  entirely the level-0 spirit champion's "On Enter: draw seven." Wave 0 dropped
  the mulligan; the setup→play gate still exists but passes immediately. This
  **falsifies** the plan's hypothesis that GA would exercise the mulligan machinery.
- **Memory cost is RANDOM.** Reserve cost (main deck) = choose N cards hand→memory
  face-down (front-loaded payload, plan correct). Memory cost (materialize) =
  banish N cards **at random** from memory (a `GENERATE_RANDOM` continuation),
  plus optional Floating-Memory chosen substitution from graveyard declared
  before the randoms. The plan's "cost = chosen payload" thesis is only half-right.
- **Combat is a Main sub-procedure, not a 7th phase.** Six linear phases stand
  (wake up, materialize, recollection, draw, main, end); declaring an attack
  during Main enters combat and returns — model it like the MTG stack.

Confirmed-correct plan assumptions: champion tracks accumulated damage vs static
life, dies at damage ≥ life, damage persists across turns, leveling carries
damage+enlighten+rested; first-turn skips (P1→main, P2→draw); materialize
once/turn; recollection returns all memory. Terminology to use in code: Effects
Stack (stack), Opportunity (priority), intent (champion's attack cards),
retaliation (defense). See [[mtg-stack-plan]] for the broader engine decision log.
