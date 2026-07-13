# Premium Arena Client — deferred UX backlog

Ideas explicitly deferred to the premium MTG client (separate app — see the
premium-client roadmap decision, 2026-07-11). The dogfooding client stays the
protocol test bench; these are polish/UX features that belong in the product.

## Target & relationship visibility (dogfood batch 12 brainstorm, saved 2026-07-13)

1. **Persistent relationship markers** — standing card-to-card relationships
   created by resolved choices (Dauntless Bodyguard's warded creature,
   equipment-style bonds, Cloak-and-Dagger exiles, cipher encodes) render a
   small link icon on BOTH cards; hovering either highlights the pair and
   names the relationship. The real fix for "what did that ETB pick three
   turns ago?" — the data already lives in instance counters
   (chosenCreature / encodedOn / attachedTo-class stamps).
2. **Resolution target-line flash** — when a targeted spell/ability resolves,
   draw the source→target arrow for ~1s even under smart-pass, so skipped
   stack windows still leave a visual trace.
3. **Hover-inspect choice stamps** — the card inspect panel lists any choice
   stamps the instance carries ("chosen: Grizzly Bears", "encoded: Hidden
   Strings"), formatted from the same counters the engine reads.

(The LOG half of this shipped in the dogfood client, batch 12: every targeted
spell/ability/choice logs `Name (owner's zone)`; targeted triggers get their
own ABILITY_TARGETED line.)

## Sideboard / outside-the-game (deferred 2026-07-13)

The sideboard zone (deck registration, owner-only visibility, Learn-class
"reveal a Lesson from outside the game", wish-class cards). Tracked as the
single rules-debt exception in `mtg/RULES-DEBT.md` — implement STRICTLY here,
then clear the ledger entry.
