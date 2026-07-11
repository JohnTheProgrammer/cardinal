# Dogfooding retrospective — fix inventory, recurrence audit, adoption strategy
(2026-07-11, after batches 1–3. Prompted by the observation that fixes kept
recurring in sibling situations: forest→plains cycling, Phantasmal→Metamorph.)

## Why recurrence happened (honest diagnosis)
A fix has three levels: (1) the INSTANCE, (2) the CLASS mechanism, (3) a GUARD
that fails when a sibling or future card lacks it. Batches 1–2 mostly reached
level 2 (a mechanism at the reported site); the sibling audit + guard were
applied inconsistently and usually only when prompted. Level-3 chokepoints
CANNOT recur (code every card flows through); per-card mechanisms WITHOUT a
lint recur the moment the next card is written bespoke.

## Fix inventory (mechanism → coverage → guard)

| Fix | Mechanism | Chokepoint? | Guard |
|---|---|---|---|
| Decision-context rendering (phantom cards) | contextCards params-only resolver | YES (one resolver, all families) | decision-render EXACTNESS + phantom-absence |
| Reveal hygiene | conceal-on-consume convention, ~25 cards fixed | no (convention) | patterns.md rule; fuzz partially |
| Minted-ability presentation | pseudoPresentation (art+name+text, all surfaces) | YES | decision-render hover checks |
| Search/choose modals | searchAnswerHooks (engine) + search family (client, shape-routed) | YES both ends | decision-render D+E (family coverage); masquerade lint |
| Decline-masquerade (63 templates) | soup masquerade filter | YES (the soup) | masquerade law test (pool-wide) |
| Enter-as-copy (3 cards) | asEntersDecision flag + stamps + entry-reset re-arm | flag per card | becomeCopyOf class LOCK (lint) |
| Payment picker names→art | openPicker `card` option | YES (one widget) | cast-dialog B |
| One-per-batch triggers | coalesceBatch (Eorlingas; Ajani precedent) | per-card flag | NONE — see gap G3 |
| Multi-target casts | targetArity ('x'/'any'/n) + TargetStage multi | per-card decl + client chokepoint | NONE mechanical — audit was manual, see G2 |
| Game-over voids choices | MTG settle sweep | YES (MTG) | eorlingas test; HS/GA NOT covered (G4) |
| Session controls above modals | controller re-mounts InfoColumn above overlays | YES (MTG) | none; HS/GA layering unchecked (G4) |
| Live status badges | badges read hasKeyword/calculate folds | YES (cardSprite) | comment only |
| Token art | minting-site audit script | script | scripts/audit-token-art.mjs (run manually) |
| Ability display names | naming lint | — | ability-name-lint (pool-wide) |
| Engine payload strictness | MODIFY_ENTITY_COUNTER throws (approved) | YES (engine core) | suite-wide by construction |
| Modal sizing / button wrap | fill-to-viewport + width-aware wrap | YES (choices.ts) | visual; no assert |

## Gaps found by THIS audit (the user's thesis confirmed)
- **G1 (fixed 2026-07-11)**: multi-target audit used the phrase "up to" only —
  missed "any number of" (Pyrokinesis, Paradoxical Outcome; both now declared
  `targetArity {max:'any'}`, client resolves 'any' = all legal targets) and
  "one or two" (Fury/Fire Covenant — division-choice machinery, already fine).
- **G2 (CLOSED 2026-07-11)**: arity lint added (masquerade-lint file) — a
  multi-target bound near validateTargets without targetArity fails. The lint's
  first run found the ABILITY AXIS: Goblin Welder / Oko −5 / Saheeli −2
  (exactly-two-target abilities were UNDRIVABLE — ability offers are singles
  too). Fixed: ability-level targetArity {min,max} + enumerate stamps +
  client minTargets (CONFIRM gated until the full set); together_as_one
  (cast, min 2) declared. 'any' added for "any number of targets"
  (Pyrokinesis, Paradoxical Outcome).
- **G3 (CLOSED 2026-07-11)**: semantic markers CARD_PUT_INTO_EXILE (`xe`) and
  COUNTERS_PLACED (`cp`) added at the replaceAction chokepoint (the gt/li
  pattern). Laelia's counter now rides the exile observer (ANY exile from her
  controller's library/graveyard, coalesceBatch — her own attack-exile flows
  through the same event, proving the chain); Emperor's reanimate rides
  COUNTERS_PLACED (ANY +1/+1 placement, not just his adapt). Every future
  "cards put into exile"/"counters placed" card observes one unified event.
- **G4 (CLOSED 2026-07-11)**: game-over-voids-choices PROMOTED into shared
  sweepGameOver (two-DSL rule — all three games; MTG's copy deleted).
  Session-bar-above-modals extended: HS (controller re-mount, MTG pattern),
  GA (info zIndex above its intra-table overlay layers). The three parallel
  InfoColumn mountings are a named promotion-pass item (task #2).

## The adoption strategy (how new cards use foundations)
1. **Chokepoints over conventions** wherever possible — the soup filter,
   pseudoPresentation, openPicker faces, badges, entry reset: a new card
   cannot bypass them.
2. **A lint per disease, not per helper** — enforce the SHAPE of the bug:
   masquerade law, becomeCopyOf lock, naming lint, token audit, DECISION_INFO,
   answerShape totality. When a fix is per-card (flags like coalesceBatch /
   targetArity), a lint must make the undeclared sibling fail (G2/G3 next).
3. **The card-authoring skill is the funnel**: new cards are written through
   `implement-mtg-cards` — its checklist now carries the foundations table
   (see the skill), so agent-authored cards hit the helpers by default and the
   lints catch what slips.
4. **Sibling audit is part of the fix definition**: a dogfooding fix is DONE
   when instance + class mechanism + sibling sweep + failing-guard all exist —
   the four-line definition now lives in the skill and CLAUDE.md conventions.
