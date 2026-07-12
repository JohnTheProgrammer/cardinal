# MTG Cube Expansion Plan

Implement the 540-card list in `docs/mtg-cards-list.txt` (a Vintage-cube-style
pool) into `src/dsls/mtg/`, rules-enforced. Companion documents:

- `src/dsls/mtg/cards/<id>/oracle.json` — per-card official Scryfall oracle
  text, THE SOURCE OF TRUTH for behavior (written by
  `scripts/generate-card-oracle.mjs` from the fetch cache).
- `docs/mtg-oracle.json` — machine-readable fetch cache (mana costs, type lines,
  keywords) for tooling and triage.
- `docs/mtg-cube-ledger.md` — one row per card: wave assignment + status.
  **No silent drops**: every listed card has a row; a card we decide not to
  implement gets an explicit `cut` status with a reason.
- `docs/patterns.md` — the pattern catalog. Every mechanism this plan
  establishes or generalizes gets cataloged there **in the same commit**, with
  its reference client — these patterns are expected to shape future DSLs and
  eventual retrofits of Hearthstone/Grand Archive.

## Standing constraints (2026-07)

1. **No edits under `src/dsls/grand-archive/`** — concurrent work is happening
   there. Reading it as a reference is fine.
2. **`src/game/` (engine primitives) changes require explicit user sign-off
   BEFORE making them.** Propose, wait, then act. Everything in this plan is
   believed implementable DSL-side (the `replaceAction` seam already exists
   engine-side); if a wave discovers otherwise, that's a stop-and-ask.
3. **General mechanisms over per-card conditionals** (user directive). New
   resource kinds, replacement effects, casting methods, etc. are registry
   entries + card data — never branches inside executors/guards.
4. All CLAUDE.md load-bearing rules apply: simultaneity law, totality law,
   golden regeneration in the same commit, batched trigger tests, dsl-ref.
5. A card's presentation `text` must match its `cards/<id>/oracle.json`.

## Architecture beachheads (established before card volume)

These are the six generalizations agreed with the user (2026-07-04), sequenced
into the waves below:

- **B1. One cost pipeline** — `computeCastCost(state, card, castPayload)` as
  the single authority (guard ≡ enumerator ≡ execute); cast payload grows
  `method: 'default' | <alternateKey>`; `alternateCosts` map on defs, parallel
  to `optionalCosts`.
- **B2. Payment-kind registry** — non-mana cost components ({life}, {sacrifice},
  {discard}, {exileFromHand}, {exileFromGraveyard}, …) each one registry entry
  with `validate` + `pay`, GA-Floating-Memory-shaped (plan rides the payload;
  guard validates whole plan; execute pays first).
- **B3. Battlefield-entry chokepoint** — every way a permanent enters composes
  through one `enterBattlefield()` helper that consults def data
  (`entersTapped`, ETB counters) and the replacement registry.
- **B4. Def-data vs. disembodied-effect rule** — unconditional/self-only facts
  are def data read at the chokepoint; granted/conditional/other-affecting
  facts are `state.effects` entries dispatched via registries.
- **B5. MTG replacement registry** — wire `replaceAction` →
  `resolveReplacements` with `MTG_REPLACEMENTS`; fold the pre-registry
  `exileOnDeath` special case into it when its first registry client lands.
- **B6. Cast-from-elsewhere permissions** — one permission shape ("castable
  from zone Z with method M, resolution destination D") generalizing the
  existing impulse-exile permissions; flashback/escape/delve/Breach/Will/
  Snapcaster are all clients.

## Waves

Each wave = system work + the card cohort that proves it, ending green:
`npm test` + `npx tsc --noEmit` pass, goldens regenerated if shifted, ledger
statuses updated, patterns.md updated, decision-log entry appended
(`memory/mtg-stack-plan.md`). Wave numbering is dependency order; a wave
STARTS with a triage pass re-verifying its cohort against oracle texts
(assignments below are coarse and expected to shift at the edges).

### Wave 0 — Type system & battlefield entry

The `type` scalar becomes a real type line: supertypes (Legendary, Basic,
Snow?), card types (`types: string[]` — artifact creatures, enchantment
creatures), subtypes already exist. Artifacts and enchantments become castable
and battlefield-resident (the `PERMANENT_TYPES` path is currently untested
beyond creatures/planeswalkers). Legend rule SBA. B3 chokepoint + B5 registry
land here (first clients: `entersTapped` def data on a test land; fold
`exileOnDeath` when W2 brings Path-style cards).
**Cohort (~12):** Mox Pearl/Sapphire/Jet/Ruby/Emerald, Sol Ring, Mind Stone,
Mana Vault, Basalt/Grim Monolith, Lightning Greaves (attach machinery exists;
equip cost simplified to activated ability — full equip rules W7), Zuran Orb
(sac-for-life awaits B2 → move to W1 if premature).
**Exit:** an artifact is cast, resolves, taps for mana in a full-game test.

### Wave 1 — The cost pipeline (B1 + B2)

Casting methods, payment kinds, X costs, phyrexian pips, `increaseCost` fold
(symmetric with `reduceCost`), cycling/channel as hand-zone activated
abilities using the same payment machinery.
**Cohort (~30):** Force of Will, Force of Negation, Force of Vigor,
Pyrokinesis, Daze, Gush, Fireblast, Snuff Out, Dismember, Gitaxian Probe,
Toxic Deluge, Everflowing Chalice, Walking Ballista, Dark/Cabal Ritual,
Lotus Petal, Black Lotus, Lion's Eye Diamond (hand-discard cost),
Chrome Mox / Mox Diamond (imprint/discard as additional cost), landcyclers
(Lórien Revealed, Generous Ent, Oliphaunt, Troll of Khazad-dûm), Channel,
Mana Tithe/Spell Pierce/Stern Scolding/Mana Leak/Miscalculation (pay-or-
countered machinery exists), Zuran Orb.
**Exit:** a pitch spell is cast with zero lands in a test; enumerator offers
both methods; goldens unchanged (default method identical).

### Wave 2 — Combat & keyword completeness

deathtouch, lifelink, vigilance, menace, reach, defender, indestructible,
ward (a cost imposed via increaseCost/trigger — decide at triage), protection
(scoped to what the cohort needs), shroud, "can't block"/"must attack" riders.
Death-reroute replacements land here (fold exileOnDeath → registry: Path to
Exile, Get Lost, Swords to Plowshares, Dauthi Voidwalker's GY-replacement).
**Cohort (~60):** the keyword-dense creatures and removal across colors
(Adeline, Baleful Strix, Questing Beast (partial riders — triage), Archon of
Cruelty, Griselbrand, Sheoldred, Orcish Bowmasters, removal suite: Swords,
Path, Fatal Push, Infernal Grasp, Cut Down, Bitter Triumph, Sheoldred's
Edict, Abrade, Unholy Heat, Galvanic Discharge, Lightning Bolt, Chain
Lightning, Burst Lightning (done), Wrath of God/Damnation/Sunfall (mass),
Karakas (legend-rule dependent bounce)).
**Exit:** batched tests for every new trigger; lifelink/deathtouch interact
correctly with trample/first-strike in combat tests.

### Wave 3 — Library: search, selection, manipulation

Tutor pattern (search with filter + fail-to-find + shuffle, as a pending
choice over a hidden zone — visibility rules matter), scry N / surveil N
generalized, look-top-N-order (Brainstorm/Sensei's Top), impulse-reveal
(Malevolent Rumble, Once Upon a Time), wheels (GY-shuffle + draw 7).
**Cohort (~40):** all fetchlands (Flooded Strand, Polluted Delta, Wooded
Foothills, Windswept Heath, Arid Mesa, Misty Rainforest, Scalding Tarn,
Verdant Catacombs, Bloodstained Mire, Marsh Flats, Prismatic Vista, Fabled
Passage), Brainstorm, Ponder, Preordain, Consider, Occult Epiphany?,
tutors (Demonic/Vampiric/Mystical/Imperial Seal/Spellseeker/Green Sun's
Zenith/Natural Order/Survival of the Fittest/Entomb/Expedition Map),
Sensei's Divining Top, Mishra's/Urza's Bauble, Bazaar of Baghdad, Wheel of
Fortune, Timetwister, Frantic Search, Faithless Looting (front half —
flashback W5).
**Exit:** deterministic search-choice tests; a fetchland cracks in a golden.

### Wave 4 — Lands

With `entersTapped` (W0), as-enters choices (shocklands pay-2-life uses B2's
life payment inside a choice), fetches (W3): implement the remaining ~80
lands — duals, shocks, fastlands, painlands? (none — check), horizon lands,
verges, triomes (multityped subtypes matter for fetchability), surveil lands
(W3 surveil), channel lands (W1 channel), Ancient Tomb, City of Traitors
(sac trigger), Strip Mine/Wasteland (destroy), Karakas (W2), Urborg/Yavimaya
(global type-grant — may defer to W6 layers), Gaea's Cradle, Tolarian
Academy, Mishra's Workshop (restricted mana exists — Rockface Village
pattern), Library of Alexandria, Mana Confluence, Starting Town,
Multiversal Passage (choose-a-basic-type — layers-lite, triage), creature-
lands DEFERRED to W6 (animation = type-changing).
**Exit:** every land in the ledger implemented or explicitly deferred with
its target wave; mana-base golden with a triome+fetch+shock deck.

### Wave 5 — Graveyard & other-zone casting (B6)

The permission framework: `castableFrom` + destination override. Flashback,
escape, delve (B2 payment kind), madness (discard-replacement → exile +
may-cast permission), unearth, retrace (Wrenn and Six emblem — the emblem
machinery exists), reanimation, mass recursion.
**Cohort (~35):** Faithless Looting/Lingering Souls/Sevinne's Reclamation
(flashback), Uro/Phlage (escape + sac-unless-escaped trigger), Treasure
Cruise/Murktide?—not listed/Nethergoyf (triage exact mechanism), Basking &
Blazing Rootwalla + Anje's Ravager (madness), Unearth-the-card, Emperor of
Bones, Reanimate/Animate Dead/Necromancy/Exhume/Shallow Grave/Corpse
Dance/Recurring Nightmare/Life // Death (back half; split shell W8),
Entomb targets (Griselbrand, Archon), Vengevine, Squee, Hogaak (convoke +
delve — convoke is a B2 payment kind), Underworld Breach, Yawgmoth's Will,
Snapcaster Mage (grants flashback), Goyfs (Barrowgoyf/Nethergoyf/Pyrogoyf —
star-CDA is W6; put the goyfs where their text demands at triage),
Dark Confidant? (no GY — just a reveal-draw trigger; earlier if trivial).
**Exit:** flashback/escape/delve each have batched tests; Breach golden.

### Wave 6 — Layers, clones, control & type change

The real CR 613 fold, scoped to cube needs: L1 copy, L2 control, L4 type,
L6 abilities, L7a-d P/T (incl. characteristic-defining abilities for the
goyfs/Nethergoyf/Grist), timestamps; dependencies only when a concrete cube
pair requires them (document the scoping in patterns.md). Replaces the
current "modifiers then plus1" two-stage fold — THE golden-canary-sensitive
change of the project; regenerate in the same commit and verify sanity.
**Cohort (~25):** Phantasmal Image, Phyrexian Metamorph, Oko, Dack Fayden,
Agatha's Soul Cauldron, Grist, creature-lands (Celestial Colonnade, Creeping
Tar Pit, Shifting Woodland), Urborg/Yavimaya (from W4), Karn Scion of Urza
(+ construct), Tezzeret, Urza Lord High Artificer, Titania, Springheart
Nantuko, Sneak Attack/Through the Breach/Show and Tell (cheat-into-play is
mostly B3, lands here for the haste/sac riders), Displacer Kitten? (blink —
mostly W2-able; triage), Ephemerate/Flickerwisp (blink + until-EOT-return
delayed triggers — may pull earlier at triage).
**Exit:** layer-order tests (Oko a Mox → elk 3/3 loses abilities; clone a
buffed creature copies base only); goldens regenerated once.

### Wave 7 — Equipment, vehicles, counters-matter

Equip (sorcery-speed activated attach), living weapon (Kaldra Compleat),
reconfigure (Lion Sash), crew (Smuggler's Copter, Esika's Chariot, Shorikai),
charge/named counters beyond plus1 where still missing.
**Cohort (~20):** Skullclamp, Umezawa's Jitte, Shadowspear, Nettlecyst,
Lavaspur Boots, Manifold Key? (no — key is W0-able), Sword of the Meek +
Thopter Foundry (combo — triggers exist), Stoneforge Mystic (full),
Currency Converter, Retrofitter Foundry, Cori-Steel Cutter, Glimmer Lens,
Cloak and Dagger Entwined, Staff of the Storyteller.
**Exit:** equip/crew batched tests; Stoneforge fetches and drops Kaldra in a
game test.

### Wave 8 — Multi-face cards: adventures, split, MDFC, transform, sagas, classes

Faces as sub-definitions on one template (the shape must survive JSON — see
patterns.md key-addressing invariant). Adventure (cast half, exile, cast
creature later — B6 permission), split (Life // Death), MDFC (Sink into
Stupor, Witch Enchanter), transform (Fable of the Mirror-Breaker chain, Jace
Vryn's Prodigy, Tamiyo Inquisitive Student, Concealing Curtains, Wan Shi
Tong?, Loot?), sagas (chapter counters + chapter triggers: Fable, Urza's
Saga (+ its construct/tutor chapters), The Legend of Roku), Class/leveling
enchantments (Stormchaser's Talent, Figure of Destiny-style level-up? Figure
is activated-stats — W2-able).
**Exit:** a saga completes ch. I→III in a test; transform round-trips with
correct state (LKI, counters).

### Wave 9 — Planeswalkers & static rule-changing effects

Authoring on existing loyalty machinery + registries for the statics: Narset/
Hullbreacher (draw replacement), Teferi Time Raveler (speed prohibition +
bounce), Leovold, Lavinia? (not listed), Jace TMS, Wrenn and Six, Minsc &
Boo, Chandra, Elspeth Storm Slayer (doubling — replacement on token mint),
Teferi Hero of Dominaria, Liliana of the Veil, Kaito, Nissa, The Wandering
Emperor (flash), Ugin, Karn (W6), Saheeli, Tamiyo Collector of Tales,
Ajani Nacatl Pariah (transform — W8 shell), Grist (W6), Oko (W6), Dack (W6).
**Exit:** prohibition/replacement statics have batched tests (two Narsets,
one draw event).

### Wave 10 — Odd subsystems & the long tail

Each self-contained; order by unlock count at triage: storm (Tendrils, Brain
Freeze), extra turns (Time Walk, Time Warp, Temporal Manipulation?—not
listed, Time Spiral), the Monarch (Palace Jailer, Coveted Jewel?—triage),
companions (Lurrus, Lutri, Zirda: deck-legality hook via validateMtgDeck +
once-per-game outside-hand cast), Doomsday, Thassa's Oracle (win-condition
replacement), The One Ring, Bolas's Citadel, Emrakul (annihilator, cast
trigger, protection), Blightsteel Colossus (infect/poison, shuffle-back
replacement), Mana Crypt (seeded coin flip), Memory Jar (delayed mass
exile-return), and every remaining `TBD` ledger row.
**Exit:** ledger has zero `TBD`/`todo` rows — everything `done` or `cut`
with reason.

### Wave 11 — Cube-complete hardening

Full-list validation test (every non-`cut` ledger card exists in `cards.ts`,
text matches oracle doc), 2–4 realistic cube decks in `MTG_DECKS`, new
full-game goldens over them, art fetch (`scripts/fetch-mtg-art.mjs` already
reads cards.ts), client smoke against the sibling repo if its MTG adapter
exists by then.

## Handoff protocol (2026-07-05 — volume batches on a lighter model)

The subsystem inventory is complete; the remaining ~180 non-FABLE `todo`
rows are COMPOSITION over documented patterns. Rules for whoever (or
whatever model) implements them:

1. **patterns.md first.** Every mechanism you need exists there with a named
   reference client. Copy the reference client's shape; do not invent.
2. **The FABLE rows are off-limits.** Ledger rows tagged `FABLE:` need new
   machinery and are reserved. If a card you're implementing turns out to
   need machinery patterns.md doesn't cover, STOP, tag its ledger row
   `FABLE: <what's missing>`, and move on — defer, don't shim.
3. **No src/game changes, ever.** If an engine seam looks necessary, the
   card is a FABLE row (see rule 2).
4. **Oracle texts are law.** each card's `cards/<id>/oracle.json` is the
   source of truth; the card's `text` field must match behavior in the same edit. No
   silent simplifications — the deviation policy is ZERO (see the
   2026-07-04 deviation passes in memory/mtg-stack-plan.md).
5. **The simultaneity law** (spec §4.1a) has caused eight logged bugs.
   Checklist before returning sibling actions: no two reads of "the top
   card"; no two same-template token mints (group counts per template); no
   stamp written and read in one batch; id mints carry `uniq`.
6. **Test discipline:** check `res.error` on every action the test depends
   on; two same-controller simultaneous triggers pose `order_triggers`
   FIRST; `passUntil('cleanup', …)` is unreachable (auto-advances); pools
   empty between steps; casting twice in a row means the caster retains
   priority — don't EXCHANGE in between.
7. **Goldens:** an intended delta shift is regenerated IN THE SAME COMMIT
   with a provenance comment (see mtg-golden.test.ts's chain); winners/
   turns/health must hold. Never delete a golden.
8. **Ledger + patterns.md updates ride the same commit** as the cards.
9. **Commit hygiene:** stage explicit file lists; grand-archive/ is a
   concurrent workstream — never `git add -A`.

## Progress

- **2026-07-04** — Plan created. Repo git-initialized (baseline `7b6a0ed`).
  Pattern catalog `docs/patterns.md` established. Oracle texts fetched
  (540/540). Ledger generated.
- **2026-07-04 — WAVE 0 COMPLETE** (three commits):
  - **0a** — `types: string[]` multi-type system; engine prototype merge over
    the array (user-approved `src/game/utility.ts` change); helpers
    `hasCardType`/`isPermanent`/`primaryType`. Pure refactor, goldens
    byte-identical. (Client adapter was migrated in the sibling repo before
    the "headless only" directive landed — see that repo's `2f08e9a`.)
  - **0b** — `enterBattlefield` chokepoint (B3); `MTG_REPLACEMENTS` wired via
    `replaceAction` (B5) with `exile_on_death` as first client (fold of the
    old counter); `entersTapped` def data (B4). Goldens regenerated
    (1898→1890, 2205→2199; outcomes identical).
  - **0c** — artifact/enchantment cardTypes; mana layer upgraded (plan
    simulates pools; multi-mana producers; colorless-first generic spending);
    `skipsUntap` def data; `validateTargets` gained optional `self` ("another
    target" clauses); `cantBeBlocked` granted keyword. Cards: 5 Moxen,
    Sol Ring, Basalt/Grim Monolith, Manifold Key (9 done; ledger updated).
  - Deferred per user hold on phase-resolution primitives: Mana Vault-style
    upkeep choices, extra turns, anything building on phase semantics.
  - NOTE for Wave 2: ACTIVATE_MANA_ABILITY has no summoning-sickness check — correct for
    lands/artifacts, must be added for creature mana abilities (Birds of
    Paradise et al.), CR 605.3a-adjacent.
- **2026-07-04 — WAVE 1 COMPLETE** (B1 + B2 landed): `computeCastCost` quote
  authority; casting methods (`alternateCosts` + `payload.method`,
  availability hooks); `MTG_PAYMENT_KINDS` registry (life / exileFromHand /
  sacrifice / returnToHand — GA-shaped: validate whole plan, pay components
  first); X + phyrexian pips in the cost algebra (lowercase notation);
  sacrifice-cost mana abilities (never auto-planned); ability
  `costComponents`; CYCLE_CARD; `targetStackSpell` / `destroyPermanent` /
  `gainLife` (cant_gain_life gate live) / `cardColors`. Cards (20): FoW, FoN,
  Force of Vigor, Daze, Gush, Fireblast, Snuff Out, Dismember, Gitaxian
  Probe, Dark/Cabal Ritual, Lotus Petal, Black Lotus, LED, Mana Tithe, Spell
  Pierce, Stern Scolding, Mana Leak, Miscalculation, Zuran Orb. 487 tests;
  goldens untouched.
  - Deferred within W1 scope: **Toxic Deluge** (-X/-X needs magnitude-carrying
    effects — an engine `Effect.data` extension to propose to the user),
    **Pyrokinesis** (damage division machinery), **Everflowing Chalice**
    (multikicker + dynamic produces), **Walking Ballista** (X counters +
    counter-removal payment kind), **Chrome Mox / Mox Diamond** (imprint /
    as-enters choices), **Mind Twist** (X's first client + random discard
    chain), **Channel** (ambient pay-life-for-mana permission), landcyclers
    (→ W3 with search). The user's phase-routing refactor landed
    (`d32fa76`/`70276aa`), so the phase-hold deferrals (Mana Vault) are
    unblocked when their wave comes.
- **2026-07-04 — WAVE 2 COMPLETE**: keywords (deathtouch/lifelink/vigilance/
  reach/menace/defender/indestructible/shroud + creature-mana-ability
  sickness), the PERMANENT_ENTERED entry event + ETB triggers, evoke as
  method+trigger, `additionalCost` (X life) + `requiresMethod` +
  discard payment kind, energy, amass, Effect.counters first client.
  Cards (20): Bolt, Swords, Wrath, Damnation, Infernal Grasp, Cut Down,
  Abrade, Unholy Heat, Galvanic Discharge, Toxic Deluge, Bitter Triumph,
  Sheoldred's Edict, Sheoldred, Baleful Strix (first artifact creature),
  Adeline, Griselbrand, Bowmasters, Solitude, Birds, Karakas. 502 tests;
  goldens shifted once for PERMANENT_ENTERED (1890→1898-era regen noted in
  test comments). Deferred: Chain Lightning (copy machinery), Fatal Push
  (zone-leave tracking), Fury/Pyrokinesis (damage division), Archon/
  Skyclave/Deep-Cavern Bat/Dauthi (linked zones / GY replacement stress
  test), Questing Beast (rider pile).
- **2026-07-04 — WAVE 3 COMPLETE**: the tutor machinery (postLibrarySearch /
  searchResolutionActions / validateSearchAnswer — searcher-only reveal,
  decline arms per CR 701.19 + totality, conceal + seeded shuffle, deckTop
  delivery), scry/surveil/top-N choices, manaValue, sacrificeSourceCost
  ability flag, sacrifice/discard payment filters (colors/type), X's first
  mana-cost client. Cards (31): 12 fetchlands (shared parameterized
  template; Fabled Passage bespoke), Brainstorm, Ponder, Preordain,
  Consider, Demonic/Vampiric/Mystical Tutor, Imperial Seal, Entomb, GSZ
  (self-shuffling), Natural Order, Survival, Expedition Map, Spellseeker,
  Wheel, Timetwister (terminal-step divergence documented), Frantic
  Search, Bazaar, Sensei's Top. Forest basic added. 512 tests; goldens
  untouched. Deferred: Baubles + Mana Vault batch (wants an UPKEEP_BEGAN
  semantic phase event — DSL-side, phase-routing now stable), Boseiju/
  Otawara channel lands (W4 with cycling-adjacent hand activation).
- **2026-07-04 — WAVE 4 COMPLETE (70 lands)**: factory-built cycles (duals,
  shocks via shared entry choice, fastlands via entersTappedIf, surveil
  lands via shared surveil, verges via onlyIfControlsSubtype, triomes
  = pure data on entersTapped+cycling, horizon lands via lifeCost) + 12
  utility lands (Ancient Tomb selfDamage, City of Traitors PLAY_LAND
  trigger, Library activationCondition, Strip Mine/Wasteland, Mana
  Confluence, Starting Town, Cradle/Academy producesDynamic, Boseiju/
  Otawara CHANNEL_CARD, Abandoned Air Temple). Plan never auto-taps
  hidden-resource mana (sacrifice/life/self-damage). 523 tests; goldens
  untouched. Deferred: Shifting Woodland/Multiversal Passage/Urborg/
  Yavimaya (W6 type effects), Shelldock Isle (W5 hideaway), Mishra's
  Workshop (keyed restricted pools, W10), Arena of Glory (exert, W10).
- **2026-07-04 — WAVE 5 COMPLETE (B6 landed, 16 cards)**: locateCastableCard
  zone authority; flashback (destination override on every stack exit),
  escape (+sac-unless-escaped), delve, madness (def-data replacement +
  timing bypass), granted-cast stamps (Snapcaster, Dauthi heist,
  madness window), blanket permissions (Breach def flag; Yawgmoth's Will as
  player-anchored rows via new shared alwaysLiveAnchors), zone-change
  replacements (gy_to_exile, dauthi_void via def `replacements`),
  END_STEP_BEGAN phase event, generic untilEndOfTurn effect expiry.
  Cards: Faithless Looting, Lingering Souls, Sevinne's Reclamation,
  Snapcaster, Treasure Cruise, Uro, Phlage, both Rootwallas, Anje's
  Ravager (mustAttack), Reanimate, Exhume, Unearth, Underworld Breach,
  Yawgmoth's Will, Dauthi Voidwalker. 534 tests; goldens regenerated once
  (END_STEP_BEGAN). Deferred: Vengevine/Hogaak/Squee (graveyard-resident
  trigger registration — needs zone-entry effect registration), Animate
  Dead/Necromancy/Recurring Nightmare/Corpse Dance/Shallow Grave (aura-
  reanimation, W7-adjacent), Emperor of Bones, Dark Confidant (upkeep
  batch), Wishclaw Talisman (control change).
- **2026-07-04 — WAVE 6a COMPLETE (12 cards)**: the layered characteristics
  pipeline (7a/7b/7c P/T fold + layer-4 type/subtype hooks + live reads
  currentTypes/currentSubtypes/isCreatureNow across combat/SBA/targeting),
  CR 305.6 intrinsic basic-type mana via manaOptionsFor, universal entry
  sickness (CR 302.6 via live types), dynamicOnly + inherited trigger
  flags (delayed one-shots from any zone). Cards: Urborg, Yavimaya,
  Celestial Colonnade, Creeping Tar Pit, Multiversal Passage, Barrowgoyf
  (combat-damage flag through the shared pipeline), Nethergoyf (escape,
  count-4 simplification documented), Pyrogoyf, Show and Tell, Sneak
  Attack, Through the Breach, Flickerwisp. 542 tests; goldens regenerated
  once (universal sickness). NEXT: Wave 6b — clones (Phantasmal Image,
  Phyrexian Metamorph), theft/control (Oko, Dack Fayden, Agatha's
  Cauldron), Shifting Woodland, Springheart Nantuko, Grist.
- **2026-07-04 — WAVE 6b COMPLETE (4 cards)**: clones via becomeCopyOf
  (wholesale instance replacement, shell-row cleanup, chokepoint re-entry;
  copy exceptions as dynamic rows), theft via gainControl (partition move
  + CR 302.6 sickness), "loses all abilities" (row de-registration +
  abilitiesLost gate), Food token, Dack's emblem. Cards: Phantasmal
  Image, Phyrexian Metamorph, Oko, Dack Fayden. 547 tests; goldens
  untouched. Deferred: Agatha's Cauldron (ability borrowing, W10),
  Springheart (W7 auras), Grist (W9), Shifting Woodland (temp-copy, W10).
- **2026-07-04 — WAVE 7 COMPLETE (16 cards)**: equipment (equipmentDef
  factory, unattach SBA, living weapon, equipped-creature triggers),
  vehicles (tapCreatures crew + layer-4 animation, Pilot crewBonus), new
  payment kinds (removeSourceCounter/tapCreatures/nontoken sacrifice),
  removeKeywords (Shadowspear), spells_cast_this_turn (flurry), buyback.
  Cards: Skullclamp, Jitte, Shadowspear, Lightning Greaves, Nettlecyst,
  Kaldra Compleat, Sword of the Meek (graveyard-resident inherited
  trigger!), Thopter Foundry, Stoneforge Mystic, Cori-Steel Cutter,
  Smuggler's Copter, Esika's Chariot (token copies), Shorikai, Recurring
  Nightmare, Shallow Grave, Corpse Dance. 557 tests; goldens regenerated
  once (spells_cast counter). Deferred: Lavaspur (ward system), Lion Sash
  (reconfigure), Animate Dead/Necromancy (aura-reanimation) → W10.
- **2026-07-04 — WAVE 8 COMPLETE (13 cards)**: multi-face machinery —
  transformTo (same-object) vs exileAndReturnTransformed (new-object),
  TRANSFORMED + MAIN1_BEGAN events, sagaTriggers factory, adventures as
  methods + adventurePlayableBy exile stamps, MDFC land backs via
  PLAY_LAND face param, split/overload as methods, availableIf mana
  gates, impulse windows spanning turns (Roku), real prowess wired onto
  Monk/Otter tokens, ACTIVATE {T} sickness creature-gated (real bug fix).
  Cards: Bonecrusher Giant, Brazen Borrower, Sink into Stupor, Witch
  Enchanter, Fable of the Mirror-Breaker (full three-chapter ride into
  Kiki), Urza's Saga, The Legend of Roku, Jace VP, Tamiyo IS, Concealing
  Curtains, Life // Death, Stormchaser's Talent, Damn. 567 tests;
  goldens regenerated once (MAIN1_BEGAN). Deferred: Ajani NP + Jennifer
  Walters → W9; Aang, Emeritus (prepare), Wan Shi Tong Librarian, Loot
  (exhaust), Figure of Fable → W10.
- **2026-07-04 — WAVE 9 COMPLETE (14 cards)**: planeswalkers & rule-changing
  statics. Systems: `prohibitCast` def hook + `castProhibitionError` guard
  scan (Teferi TR, Jennifer Walters — statics as def data, zero rows);
  player-anchored permission rows for timing widening (`sorceries_flash`
  with expiresAfterTurn, permanent `retrace` — Wrenn's emblem is a row that
  never dies); 'retrace' builtin computeCastCost method (own mana + discard
  a land) + locateCastableCard branch; draw replacements `draw_limit` /
  `hullbreach` (pre-draw counter read; hullbreach RE-EMITS the count-1
  chain so each surplus draw mints its own Treasure); `doublesTokens` in
  the mintCreatureTokens chokepoint; `loyaltyAtInstantSpeed` (TWE);
  UPKEEP_BEGAN semantic event; emblem-with-trigger as a placed
  `types:['emblem']` entity (Chandra); Grist's dual print + battlefield
  layer-4 creature strip. Cards: Narset PoV, Hullbreacher, Leovold,
  Teferi Time Raveler, Jennifer Walters // She-Hulk, The Wandering
  Emperor, Liliana of the Veil, Chandra ToD, Elspeth Storm Slayer,
  Wrenn and Six, Jace TMS, Minsc & Boo, Ajani Nacatl Pariah // Avenger,
  Grist. 585 tests; goldens regenerated once (UPKEEP_BEGAN, 1971/2294).
  Batched showcase: two Cats die in one combat batch → ordered vengeance
  firings, first flips Ajani, stale second fizzles gracefully. Deferred
  to W10: Jace WoM, Nissa WStW, Teferi HoD, Kaito, Saheeli SA, Tamiyo
  CoT, Karn SoU, Tezzeret CC, Ugin EotS (reasons in ledger). Documented
  deviations: Narset −2 bottoms in current order; Chandra +1 drops the
  uncast 2-damage rider; JTMS −12 exiles without the shuffle.
