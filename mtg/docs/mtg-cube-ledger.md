# MTG Cube Ledger

One row per card in `docs/mtg-cards-list.txt` — the no-silent-drops
checklist for `docs/mtg-cube-plan.md`. Wave/Status are hand-curated at wave
triage (this generator preserves them; it only adds rows / refreshes types).
Status values: `todo` · `done` · `cut: <reason>`.

| Card | Section | Type | Wave | Status |
| --- | --- | --- | --- | --- |
| Aang's Iceberg | White | Enchantment | 10 | done (jail + waterbend tapHelp) |
| Abandoned Air Temple | White | Land | 4 | done |
| Adeline, Resplendent Cathar | White | Legendary Creature — Human Knight | 2 | done |
| Ajani, Nacatl Pariah | White | Legendary Creature — Cat Warrior // Legendary Planeswalker — Ajani | 9 | done (flip = one decision per death batch; back face oracle-exact incl. the 0's red rider and typed −4 keeps) |
| Appa, Steadfast Guardian | White | Legendary Creature — Bison Ally | 10 | done (airbend grants + exile-cast Ally trigger) |
| Balance | White | Sorcery | 10 | done (per-category keep choices to the smallest board) |
| Cathar Commando | White | Creature — Human Soldier | 10 | done |
| Containment Priest | White | Creature — Human Cleric | 10 | done (uncast-creature replacement — stack-origin check) |
| Council's Judgment | White | Sorcery | 10 | done (sequential vote chain) |
| Damn | White | Sorcery | 8 | done |
| Eagles of the North | White | Creature — Bird Soldier | 10 | done (team pump + plainscycling via cycling_search) |
| Elite Spellbinder | White | Creature — Human Cleric | 10 | done (hand exile + costPenalty stamp) |
| Elspeth, Storm Slayer | White | Legendary Planeswalker — Elspeth | 9 | done (doublesTokens — the mintCreatureTokens chokepoint) |
| Emeritus of Truce | White | Creature — Cat Cleric // Instant | 10 | done (prepare — CAST_PREPARED_SPELL casts a lifted spellFace copy; ETB Inkling + conditional prepare; face = Swords to Plowshares) |
| Enduring Innocence | White | Enchantment Creature — Sheep Glimmer | 10 | done (once-per-turn latch + enduring return as enchantment) |
| Ephemerate | White | Instant | 10 | done (rebound: cast-time one-shot stamp + upkeep cast window) |
| Erode | White | Instant | 10 | done (shares the path ransom) |
| Flickerwisp | White | Creature — Elemental | 6 | done |
| Get Lost | White | Instant | 10 | done (Map tokens + explore) |
| Giver of Runes | White | Creature — Kor Cleric | 10 | done (protection rows — targeting + damage enforcement) |
| Glimmer Lens | White | Artifact — Equipment | 10 | done (For Mirrodin! + pack-attack draw) |
| Guardian Scalelord | White | Creature — Dragon | 10 | done (backup grants incl. the plunder trigger) |
| Guide of Souls | White | Creature — Human Cleric | 10 | done (energy + anoint) |
| Jacked Rabbit | White | Creature — Rabbit Warrior | 10 | done (ravenous + power-scaled litters) |
| Jennifer Walters | White | Legendary Creature — Human Advisor Hero // Legendary Creature — Gamma Hero | 9 | done (prohibitCast static + sorcery-speed transform) |
| Karakas | White | Legendary Land | 2 | done |
| Leyline Binding | White | Enchantment | 10 | done (domain reduceCost + jail pattern) |
| Lion Sash | White | Artifact Creature — Equipment Cat | 10 | done (reconfigure: attach/unattach, no-creature while attached, counter-scaled boost) |
| Loran of the Third Path | White | Legendary Creature — Human Artificer | 10 | done (optional targeted-trigger destroy + parley) |
| Luminarch Aspirant | White | Creature — Human Cleric | 10 | done (COMBAT_BEGAN event) |
| Mana Tithe | White | Instant | 1 | done |
| Mother of Runes | White | Creature — Human Cleric | 10 | done (protection rows) |
| Mox Pearl | White | Artifact | 0 | done |
| Night Nurse, Healer of Heroes | White | Legendary Creature — Human Doctor Hero | 10 | done (diedOnTurn graveyard stamps) |
| Ocelot Pride | White | Creature — Cat | 10 | done (life_gained_this_turn + ascend/city blessing + grouped litters) |
| Oust | White | Sorcery | 10 | done (second from top) |
| Overlord of the Mistmoors | White | Enchantment Creature — Avatar Horror | 10 | done (impending: time counters + layer-4 shell) |
| Palace Jailer | White | Creature — Human Soldier | 10 | done (the monarch: crown/steal/end-step draw; jail released on crown change) |
| Parallax Wave | White | Enchantment | 10 | done (fading + jail release) |
| Path to Exile | White | Instant | 10 | done (victim basic fetch, tapped) |
| Phelia, Exuberant Shepherd | White | Legendary Creature — Dog | 10 | done (attack blink with end-step return row) |
| Portable Hole | White | Artifact | 10 | done (jail pattern) |
| Prismatic Ending | White | Sorcery | 10 | done (converge via colorsSpent stamp) |
| Reprieve | White | Instant | 10 | done (a RETURN, not a counter) |
| Sage of the Skies | White | Creature — Human Monk | 10 | done (copyOnSecondSpell) |
| Sanguine Evangelist | White | Creature — Vampire Cleric | 10 | done (battle cry + bat on enter/dies) |
| Securitron Squadron | White | Artifact Creature — Robot | 10 | done (squad via multikicker token copies) |
| Serra Paragon | White | Creature — Angel | 10 | done (paragon recast rider — LEFT_BATTLEFIELD watcher) |
| Sevinne's Reclamation | White | Sorcery | 5 | done |
| Skyclave Apparition | White | Creature — Kor Spirit | 10 | done (seize + illusion refund) |
| Solitude | White | Creature — Elemental Incarnation | 2 | done |
| Staff of the Storyteller | White | Artifact | 10 | done (story counters on token ETBs) |
| Stoneforge Mystic | White | Creature — Kor Artificer | 7 | done |
| Sunfall | White | Sorcery | 10 | done (mass exile + incubator transform token) |
| Swords to Plowshares | White | Instant | 2 | done |
| The Wandering Emperor | White | Legendary Planeswalker | 9 | done (flash; instant loyalty gated by the exact enteredOnTurn stamp) |
| Thraben Inspector | White | Creature — Human Soldier | 10 | done (investigate) |
| Unexpectedly Absent | White | Instant | 10 | done (library insert at X) |
| Voice of Victory | White | Creature — Human Bard | 10 | done (mobilize + prohibitCast static) |
| Winds of Abandon | White | Sorcery | 10 | done (overload + per-victim basic ransoms) |
| Witch Enchanter | White | Creature — Human Warlock // Land | 8 | done |
| Wrath of God | White | Sorcery | 2 | done |
| Abhorrent Oculus | Blue | Creature — Eye | 10c | done (capability C — presentation-layer visibility. GAMEPLAY: a `faceDown` instance counter short-circuits the BASE of currentTypes/currentSubtypes/calculatePower/calculateToughness → vanilla 2/2 colorless creature BEFORE the modifier fold (a pump still folds to 3/3); instanceColors/instanceName + a legend-rule skip cover colors/name; TURN_FACE_UP special action pays the real creature card's mana cost, clears faceDown, registers the real abilities. ENGINE: NEW `EntityLayer`/`GameDefinition.presentationLayers` hook (types.ts) + per-layer projection in playerView (view.ts) — a face-down permanent ships an ACTIVE 2/2 shell to EVERY viewer (viewer-independent) and a `[controller]`-only base layer with the real identity; the real templateId lives in `entityId`, redacted by the VIEW, never in counters. Entities without the hook project exactly as before. DSL: `additionalCost:{exileFromGraveyard:{count:6}}`; each-opponent's-upkeep trigger → reusable `manifestDread` helper (look at top 2 → choice: one face down via `manifestFaceDown`, other to graveyard; ordinal-offset windows [2N,2N+2) keep batched Oculi from colliding); `face_down_creature` shell template backs the client snapshot) |
| Aether Spellbomb | Blue | Artifact | TBD | done (two sac abilities: bounce a creature / draw) |
| Ancestral Recall | Blue | Instant | 10 | done |
| Astrologian's Planisphere | Blue | Artifact — Equipment | 10c | done (equipmentDef; job select = living-weapon minting a 1/1 hero_token; granted Wizard type via aura modifySubtypes; granted ability = attachedTo-gated SPELL_CAST-noncreature + CARD_DRAWN-ordinal-3 triggers adding +1/+1) |
| Brain Freeze | Blue | Instant | 10 | done (storm mill) |
| Brainstorm | Blue | Instant | 3 | done |
| Brazen Borrower | Blue | Creature — Faerie Rogue // Instant — Adventure | 8 | done |
| Consider | Blue | Instant | 3 | done |
| Counterspell | Blue | Instant | 10 | done |
| Daze | Blue | Instant | 1 | done |
| Displacer Kitten | Blue | Creature — Cat Beast | TBD | done (noncreature-cast flicker, up-to-one targeted trigger) |
| Echo of Eons | Blue | Sorcery | 5 | done (Timetwister wheel + flashback) |
| Emeritus of Ideation | Blue | Creature — Human Wizard // Instant | 10 | done (prepare — enters prepared; attack exile-8-from-gy re-prepare; face = Ancestral Recall) |
| Emry, Lurker of the Loch | Blue | Legendary Creature — Merfolk Wizard | TBD | done (affinity via reduceCost; ETB mill 4; tap grants same-turn graveyard cast at printed cost) |
| Faerie Mastermind | Blue | Creature — Faerie Rogue | TBD | done (pre-cube pool) |
| Flash | Blue | Instant | TBD | done (sneak choice → enterBattlefield → pay-cost-minus-2-or-sacrifice chain) |
| Flow State | Blue | Sorcery | TBD | done (dig_hand_bottom: 1, or 2 with instant+sorcery in graveyard) |
| Force of Negation | Blue | Instant | 1 | done |
| Force of Will | Blue | Instant | 1 | done |
| Forensic Gadgeteer | Blue | Creature — Vedalken Artificer Detective | TBD | done (artifact-cast investigate + scoped reduceAbilityCostFor) |
| Frantic Search | Blue | Instant | 3 | done |
| Gitaxian Probe | Blue | Sorcery | 1 | done |
| Gush | Blue | Instant | 1 | done |
| Hullbreacher | Blue | Creature — Merfolk Pirate | 9 | done (hullbreach replacement — per-draw Treasure, chain-preserving) |
| Jace, the Mind Sculptor | Blue | Legendary Planeswalker — Jace | 9 | done (fateseal reveal-to-controller; −12 exact — hand shuffled in as the new library) |
| Jace, Vryn's Prodigy | Blue | Legendary Creature — Human Wizard // Legendary Planeswalker — Jace | 8 | done |
| Jace, Wielder of Mysteries | Blue | Legendary Planeswalker — Jace | 10 | done (empty-draw win replacement + deterministic −8) |
| Kappa Cannoneer | Blue | Artifact Creature — Turtle Warrior | 10 | done (improvise via tapArtifacts kind; printed ward {4}) |
| Lórien Revealed | Blue | Sorcery | 3 | done (draw three + islandcycling) |
| Ledger Shredder | Blue | Creature — Bird Advisor | TBD | done (connive on any player's second spell — stacked draw/discard/conditional counter) |
| Lose Focus | Blue | Instant | 10 | done (replicate via multikicker copies) |
| Malcolm, Alluring Scoundrel | Blue | Legendary Creature — Siren Pirate | TBD | done (combat-damage chorus loot; 4+ counters grant the discard a free same-turn graveyard cast) |
| Mana Drain | Blue | Instant | 10 | done (delayed main-phase {C} gift row) |
| Mana Leak | Blue | Instant | 1 | done |
| Memory Lapse | Blue | Instant | 10 | done (counter-to-top) |
| Miscalculation | Blue | Instant | 1 | done |
| Mox Sapphire | Blue | Artifact | 0 | done |
| Mystic Confluence | Blue | Instant | 10 | done (repeated-modal seam: `modal`/`validateModal` + `modes`/`modeTargets` payload) |
| Mystical Tutor | Blue | Instant | 3 | done |
| Narset, Parter of Veils | Blue | Legendary Planeswalker — Narset | 9 | done (draw_limit replacement; −2 bottoms in seeded random order — subset SHUFFLE_FIELD) |
| Occult Epiphany | Blue | Instant | TBD | done (draw X, discard X choice, Spirit per card type among the batch) |
| Otawara, Soaring City | Blue | Legendary Land | 4 | done |
| Paradoxical Outcome | Blue | Instant | TBD | done (any-number targets — validateTargets loop; enumeration stays single-target by design) |
| Phantasmal Image | Blue | Creature — Illusion | 6 | done |
| Ponder | Blue | Sorcery | 3 | done |
| Preordain | Blue | Sorcery | 3 | done |
| Proft's Eidetic Memory | Blue | Legendary Enchantment | TBD | done (ETB draw + source-anchored no_max_hand row; combat counters = drawn−1) |
| Quantum Riddler | Blue | Creature — Sphinx | 10 | done (warp + flying + ETB draw; draw-doubling static via `quantum_draw` replacement — a once-per-draw-EVENT +1 gated on the fresh head, `continuation`-marked so the internal chain isn't re-doubled) |
| Remand | Blue | Instant | 10 | done (counter-to-hand) |
| Sewer-veillance Cam | Blue | Artifact | TBD | done (flash; enters-or-leaves tap/untap choice; sac draw 2) |
| Shelldock Isle | Blue | Land | 5 | done (hideaway 4 + gated free-play grant via granted-cast stamps) |
| Show and Tell | Blue | Sorcery | 6 | done |
| Sink into Stupor | Blue | Instant // Land | 8 | done |
| Skycoach Conductor | Blue | Creature — Bird Pilot // Instant | 10 | done (prepare — flash; enters prepared; face = All Aboard blink of a non-Pilot creature) |
| Snapcaster Mage | Blue | Creature — Human Wizard | 5 | done |
| Spell Pierce | Blue | Instant | 1 | done |
| Spellseeker | Blue | Creature — Human Wizard | 3 | done |
| Stern Scolding | Blue | Instant | 1 | done |
| Stock Up | Blue | Sorcery | TBD | done (shared dig_hand_bottom: keep 2 of top 5, rest to bottom in chosen order) |
| Stormchaser's Talent | Blue | Enchantment — Class | 8 | done |
| Subtlety | Blue | Creature — Elemental Incarnation | TBD | done (flash + evoke; ETB tucks a creature/PW spell — owner picks top/bottom via SPELL_COUNTERED toZone deck) |
| Tamiyo, Inquisitive Student | Blue | Legendary Creature — Moonfolk Wizard // Legendary Planeswalker — Tamiyo | 8 | done |
| Thassa's Oracle | Blue | Creature — Merfolk Wizard | 10 | done (devotion dig, random-order bottoming, resolution win) |
| The Wondrous Wasp | Blue | Legendary Creature — Human Hero | TBD | done (Tidebinder linked-silence idiom: tap + abilitiesLost, lifted on leave) |
| Thieving Skydiver | Blue | Creature — Merfolk Rogue | TBD | done (kicker X as multikicker {1}×X; kicked ETB steal + Equipment attach) |
| Thought Scour | Blue | Instant | 10 | done |
| Thundertrap Trainer | Blue | Creature — Otter Wizard | TBD | done (offspring via zero-min optionalCosts + 1/1 printed-override copy; Narset dig-4) |
| Time Spiral | Blue | Sorcery | 10 | done (self-exile + timetwister effect + untap-six choice) |
| Time Walk | Blue | Sorcery | 10 | done (extra_turns counter + the approved ResolvedTurn.activePlayerId engine override) |
| Time Warp | Blue | Sorcery | 10 | done (targeted extra turn) |
| Timetwister | Blue | Sorcery | 3 | done |
| Tinker | Blue | Sorcery | 3 | done (additionalCost sacrifice an artifact + tutor an artifact to the battlefield) |
| Tishana's Tidebinder | Blue | Creature — Merfolk Wizard | TBD | done (counters a stack ability; abilitiesLost linked to the Tidebinder via its leave trigger) |
| Tolarian Academy | Blue | Legendary Land | 4 | done |
| Treasure Cruise | Blue | Sorcery | 5 | done |
| Upheaval | Blue | Sorcery | TBD | done (return all permanents to owners' hands) |
| Urza, Lord High Artificer | Blue | Legendary Creature — Human Artificer | 10N | done (ETB Construct with a "+1/+1 per artifact" CDA token; mana ability with a `tapPermanent` cost — first no-self-tap mana cost; {5} shuffle→IMPULSE_TOP_OF_LIBRARY reads the post-shuffle top and grants a free play) |
| Wan Shi Tong, All-Knowing | Blue | Legendary Creature — Bird Spirit | 10c | done (NEW coalesceBatch trigger flag = CR 603.2a batch-once + NEW CARD_PUT_INTO_LIBRARY event; librarize mints 2 Spirits once per library-put batch; ETB targeted-trigger tuck → owner places top-2/bottom; spirit_wst_token blockRestrictSubtype:'Spirit') |
| Wan Shi Tong, Librarian | Blue | Legendary Creature — Bird Spirit | 10 | done (NEW LIBRARY_SEARCHED event at the postLibrarySearch chokepoint; flash, X-ETB counters+draw, opponent-search trigger) |
| Animate Dead | Black | Enchantment — Aura | 10 | done (NEW reanimation-aura seam: reanimateAndAttach reanimates the graveyard creature + attaches on resolution; −1/−0 aura:true modifier; sacrificeHostOnLeave def-flag at the LEFT_BATTLEFIELD chokepoint) |
| Archon of Cruelty | Black | Creature — Archon | 5 | done (enters-or-attacks → edict + discard + drain 3, you draw + gain 3; stacked so batched draws don't collide) |
| Barrowgoyf | Black | Creature — Lhurgoyf | 6 | done |
| Bitter Triumph | Black | Instant | 2 | done |
| Black Widow, Super Spy | Black | Legendary Creature — Human Spy Hero | 10 | done (combat exile-until-nonland; counter-or-impulse choice; any-mana rider not modeled) |
| Bloodchief's Thirst | Black | Sorcery | 10 | done (kicker) |
| Bolas's Citadel | Black | Legendary Artifact | 10 | done (top-of-library casting for life — 'citadel' method + PLAY_LAND deck-top; ten-permanent tribute) |
| Bone Shards | Black | Sorcery | 10 | done (either-or additional cost as methods) |
| Cabal Ritual | Black | Instant | 1 | done |
| Caustic Bronco | Black | Creature — Snake Horse Mount | TBD | done (attack reveal-to-hand + saddled-gated life loss; Saddle 3 = sorcery-speed tapCreatures with source exclusion) |
| Chain of Smog | Black | Sorcery | TBD | done (victim discards two, may chain a copy at a new target) |
| Collective Brutality | Black | Sorcery | 10 | done (NEW escalate def field = MtgCostComponents ×(modes−1), folded into a discard cost component by computeCastCost; 3 modes via optionalCosts min1/max3 — expose reuses Duress's shared pick choice (new instant_sorcery filter), wither is a -2/-2 EOT modifier, drain is health/gainLife) |
| Concealing Curtains | Black | Creature — Wall // Creature — Eye Horror | 8 | done |
| Corpse Dance | Black | Instant | 7 | done |
| Crabomination | Black | Creature — Crab Demon | 10c | done (NEW emerge alt-cost = alternateCosts.emerge {sacrifice artifact} + a computeCastCost special-case reducing generic by the sacrificed artifact's manaValue, gated to method:'emerge'; ETB target opponent exiles top-of-library + seeded-random graveyard + seeded-random hand card → caster free-casts ONE via a freeCastGroup latch [crab_latch strips siblings on first cast]; lands among them carry no PLAY permission) |
| Cut Down | Black | Instant | 2 | done |
| Damnation | Black | Sorcery | 2 | done |
| Dark Confidant | Black | Creature — Human Wizard | 10 | done (upkeep reveal-to-hand at mana-value life) |
| Dark Ritual | Black | Instant | 1 | done |
| Dauthi Voidwalker | Black | Creature — Dauthi Rogue | 5 | done |
| Deep-Cavern Bat | Black | Creature — Bat | 5 | done (hand-exile jail, optional; returns to hand on leave) |
| Demonic Tutor | Black | Sorcery | 3 | done |
| Doomsday | Black | Sorcery | 10 | done (five-pile from library+graveyard, self excluded) |
| Duress | Black | Sorcery | 10 | done (shared reveal-and-pick template) |
| Emperor of Bones | Black | Creature — Skeleton Noble | TBD | done (combat jailedBy exile + Adapt 2; reanimate COUPLED to adapt (no counter-added event) — haste + end-step sac) |
| Entomb | Black | Instant | 3 | done |
| Exhume | Black | Sorcery | 5 | done |
| Fatal Push | Black | Instant | 10 | done (revolt via LEFT_BATTLEFIELD provenance counter) |
| Grief | Black | Creature — Elemental Incarnation | TBD | done (evoke + ETB targeted discard; reuses the duress pick) |
| Griselbrand | Black | Legendary Creature — Demon | 2 | done |
| Harvester of Misery | Black | Creature — Spirit | TBD | done (ETB -2/-2 to OTHERS + channel discard-from-hand -2/-2) |
| Hymn to Tourach | Black | Sorcery | 10 | done (seeded random discards) |
| Imperial Seal | Black | Sorcery | 3 | done |
| Infernal Grasp | Black | Instant | 2 | done |
| Inquisition of Kozilek | Black | Sorcery | 10 | done |
| Iron-Shield Elf | Black | Creature — Elf Warrior | TBD | done (discard-cost ability grants indestructible UEOT + taps self) |
| Life // Death | Black | Sorcery // Sorcery | 8 | done |
| Liliana of the Veil | Black | Legendary Planeswalker — Liliana | 9 | done (−6 = two chained choices: split, then condemn) |
| Metamorphosis Fanatic | Black | Creature — Human Cleric | 10 | done (NEW miracle: DRAW_CARD stamps miracleWindow on the first draw → alternateCosts.miracle {mana:'1B'}; ETB reanimate-up-to-one with a NEW keyword-counter (lifelinkCounter, hasKeyword reads <kw>Counter)) |
| Mind Twist | Black | Sorcery | TBD | done (X random discards via generateRandom count=x) |
| Moonshadow | Black | Creature — Elemental | 10 | done (NEW CARD_PUT_INTO_GRAVEYARD event at the graveyard chokepoint; enters with six −1/−1 via negative plus1; feed removes one per permanent-card graveyard-entry — per-card firing, no batch primitive) |
| Mox Jet | Black | Artifact | 0 | done |
| Necromancy | Black | Enchantment | 10 | done (shares reanimateAndAttach + sacrificeHostOnLeave; flash via validateCast; sacIfInstantSpeed stamps castAtInstantSpeed at cast → dynamicOnly necro_doom self-sacs at next end step ≈ cleanup) |
| Nethergoyf | Black | Creature — Lhurgoyf | 6 | done |
| Night's Whisper | Black | Sorcery | 10 | done |
| Orcish Bowmasters | Black | Creature — Orc Archer | 2 | done |
| Overlord of the Balemurk | Black | Enchantment Creature — Avatar Horror | TBD | done (impending 5 + ETB/attacks mill 4 + graveyard-reclaim) |
| Reanimate | Black | Sorcery | 5 | done |
| Recurring Nightmare | Black | Enchantment | 7 | done |
| Sedgemoor Witch | Black | Creature — Human Warlock | TBD | done (wardLife — life-ransom ward arm on ward_ransom; stacked magecraft Pests) |
| Shallow Grave | Black | Instant | 7 | done |
| Sheoldred, the Apocalypse | Black | Legendary Creature — Phyrexian Praetor | 2 | done |
| Sheoldred's Edict | Black | Instant | 2 | done |
| Snuff Out | Black | Instant | 1 | done |
| Super Shredder | Black | Legendary Creature — Mutant Ninja Human | TBD | done (LEFT_BATTLEFIELD → +1/+1 counter) |
| Tendrils of Agony | Black | Sorcery | 10 | done (storm — per-copy retarget choices) |
| Thoughtseize | Black | Sorcery | 10 | done |
| Toxic Deluge | Black | Sorcery | 2 | done |
| Troll of Khazad-dûm | Black | Creature — Troll | 3 | done (parametric menace via minBlockers def-data; swampcycling) |
| Twilight Diviner | Black | Creature — Elf Cleric | TBD | done (surveil_bin + PERMANENT_ENTERED fromField provenance + once-per-turn latch + copy token) |
| Unearth | Black | Sorcery | 5 | done |
| Urborg, Tomb of Yawgmoth | Black | Legendary Land | 6 | done |
| Vampiric Tutor | Black | Instant | 3 | done |
| Wishclaw Talisman | Black | Artifact | 3 | done (wish counters + tutor-to-hand + opponent gains control) |
| Yawgmoth's Will | Black | Sorcery | 5 | done |
| Abrade | Red | Instant | 2 | done |
| Anger | Red | Creature — Incarnation | 10 | done (NEW graveyardStatic def seam — the graveyard analogue of staticAbilities; onStateSettled add-if-missing registers an aura+inherited modifier anchored to the graveyard card, the sweep keeps it alive there, matchTarget gates the live condition reading PRINTED subtypes to dodge the fold recursion) |
| Anje's Ravager | Red | Creature — Vampire Berserker | 5 | done |
| Arena of Glory | Red | Land | 10 | done (exert = stun; hasteRider pool → creature spells enter with haste EOT) |
| Batroc the Leaper | Red | Legendary Creature — Human Villain | TBD | done (multikicker counters via the Ballista resolveSpell seam; power-scaled damage to up to X targets) |
| Blazing Rootwalla | Red | Creature — Lizard | 5 | done |
| Bonecrusher Giant | Red | Creature — Giant // Instant — Adventure | 8 | done |
| Broadside Bombardiers | Red | Creature — Goblin Pirate | TBD | done (boast via the new attackedOnTurn stamp + oncePerTurn; sacrificedMv provenance on the minted ability) |
| Burst Lightning | Red | Instant | TBD | done (pre-cube pool) |
| Chain Lightning | Red | Sorcery | 10 | done (pay-{R}{R}-to-copy chain, planAndPay) |
| Chandra, Torch of Defiance | Red | Legendary Planeswalker — Chandra | 9 | done (+1 exact via the cast-window pattern — cast at resolution or 2 damage each opponent) |
| Cori-Steel Cutter | Red | Artifact — Equipment | 7 | done |
| Death-Greeter's Champion | Red | Creature — Human Warrior | TBD | done (dash: alt cost + haste modifier + one-shot end-step return row; backup 1 granting double strike) |
| Delayed Blast Fireball | Red | Instant | 10 | done (foretell FACE DOWN — per-entity `visibility:'owner'` override + `redactDelta`; 2 dmg to each opponent+their creatures, 5 if cast from exile via the fromZone stamp) |
| Detective's Phoenix | Red | Enchantment Creature — Phoenix | 10 | done (bestow seam + NEW collectEvidence payment kind + graveyardCasting method 'bestow') |
| Dragon's Rage Channeler | Red | Creature — Human Shaman | TBD | done (delirium = aura modifier gated live by matchTarget (+2/+2, flying, mustAttack) + surveil on noncreature cast) |
| Etali, Primal Conqueror // Etali, Primal Sickness | Red | Legendary Creature — Elder Dinosaur // Phyrexian Elder Dinosaur | 10c | done (two faces linked by transformTo; ETB each player exiles-until-nonland → free-cast stamps [grantedCast + impulsePlayableBy=controller for cross-owner]; {9}{G/P} sorcery-speed transform via NEW Phyrexian-in-ACTIVATE_ABILITY payment [phyrexianLife threaded through resolveManaCost, life charged at activation, inert for all existing abilities]; back 11/11 indestructible + combat-damage→poison trigger) |
| Fable of the Mirror-Breaker | Red | Enchantment — Saga // Enchantment Creature — Goblin Shaman | 8 | done |
| Faithless Looting | Red | Sorcery | 5 | done |
| Fear of Missing Out | Red | Enchantment Creature — Nightmare | TBD | done (ETB loot; delirium first-attack → untap + extra combat via extra_combats reroute) |
| Fiery Confluence | Red | Sorcery | 10 | done (repeated-modal seam, with Mystic Confluence) |
| Fireblast | Red | Instant | 1 | done |
| Firebolt | Red | Sorcery | 10 | done (flashback) |
| Flame Slash | Red | Sorcery | 10 | done |
| Fury | Red | Creature — Elemental Incarnation | 10 | done (evoke + reflexive 4-damage division) |
| Galvanic Discharge | Red | Instant | 2 | done |
| Gau, Feral Youth | Red | Legendary Creature — Human Berserker | 10 | done (NEW cards_left_graveyard_this_turn counter bumped at a graveyard-LEAVE chokepoint (symmetric to graveyard-entry); Rage attack +1/+1; end-step power damage) |
| Generous Plunderer | Red | Creature — Human Rogue | TBD | done (optional upkeep Treasure + reflexive opponent tapped-Treasure + attack artifact-count damage) |
| Goblin Bombardment | Red | Enchantment | TBD | done (sac-a-creature ability → 1 damage any target) |
| Goblin Engineer | Red | Creature — Goblin Artificer | 3 | done (ETB tutor-to-graveyard + Unearth-shaped artifact reanimator MV≤3) |
| Goblin Welder | Red | Creature — Goblin Artificer | 10 | done (two-target {T} swap: sacrifice a battlefield artifact + enterBattlefield an artifact card from that player's graveyard; both-or-nothing via ordinary re-validation fizzle) |
| Gut, True Soul Zealot | Red | Legendary Creature — Goblin Shaman | TBD | done (whenever-you-attack optional sacrifice → 4/1 menace Skeleton tapped and attacking, via Adeline's `enterCounters` seam; Background is text-only deckbuilding) |
| Headliner Scarlett | Red | Legendary Creature — Human Warlock | TBD | done (haste; ETB fans cantBlock over target player.s creatures; upkeep impulse) |
| Hexing Squelcher | Red | Creature — Goblin Sorcerer | TBD | done (uncounterable self + team static; wardLife 2; grantWardLife team ward) |
| Impractical Joke | Red | Sorcery | TBD | done (3 damage to up-to-one creature/planeswalker; prevention clause inert in this pool) |
| Inti, Seneschal of the Sun | Red | Legendary Creature — Human Knight | 10 | done (attack reflexive discard→pump+trample; discard-triggered impulse) |
| Ivora, Insatiable Heir | Red | Legendary Creature — Vampire Warrior | 10 | done (Blood on ETB/combat + discard-triggered +1/+1) |
| Laelia, the Blade Reforged | Red | Legendary Creature — Spirit Warrior | 10 | done (attack impulse + coupled self-counter; zone-exile clause approximated to the self-exile) |
| Legion Extruder | Red | Artifact | 5 | done (ETB 2 to any target via Phlage aim; Golem factory on sacrifice another artifact) |
| Lightning Bolt | Red | Instant | 2 | done |
| Magda, Brazen Outlaw | Red | Legendary Creature — Dwarf Berserker | 3 | done (Dwarf anthem; BECAME_TAPPED semantic event → Treasure via stacked ability; sac-5-Treasures tutor) |
| Marauding Mako | Red | Creature — Shark Pirate | 10 | done (discard-triggered +1/+1 per card + cycling; cycling now emits DISCARD_CARD) |
| Melded Moxite | Red | Artifact | TBD | done (ETB loot + sac → tapped 2/2 Robot token) |
| Mine Collapse | Red | Instant | TBD | done (sac-a-Mountain alt cost, your-turn-only, + 5 damage) |
| Mox Ruby | Red | Artifact | 0 | done |
| Oliphaunt | Red | Creature — Elephant | 3 | done (attack: targeted +2/+0 & trample to another creature + mountaincycling) |
| Phyrexian Dragon Engine | Red | Artifact Creature — Phyrexian Dragon | 5 | done (NEW graveyard-activation seam: unearth returns it (haste + end-step exile) + enters-from-graveyard wheel) |
| Pyrogoyf | Red | Creature — Lhurgoyf | 6 | done |
| Pyrokinesis | Red | Instant | 10 | done (pitch + announced damage division) |
| Ragavan, Nimble Pilferer | Red | Legendary Creature — Monkey Pirate | TBD | done (combat-damage Treasure + impulse from damaged library + dash) |
| Robber of the Rich | Red | Creature — Human Archer Rogue | TBD | done (attack impulse from a hand-flooded defender (any-color rider omitted)) |
| Screaming Nemesis | Red | Creature — Spirit | TBD | done (pre-cube pool) |
| Sear | Red | Instant | 10 | done |
| Seasoned Pyromancer | Red | Creature — Human Shaman | TBD | done (ETB loot-2 Elemental-per-nonland + graveyard-activated exile-self token ability) |
| Sneak Attack | Red | Enchantment | 6 | done |
| Squee, Goblin Nabob | Red | Legendary Creature — Goblin | 10 | done (upkeep return from the graveyard — inherited zone) |
| Suplex | Red | Sorcery | 10 | done (modal methods) |
| Tarfire | Red | Kindred Instant — Goblin | 10 | done |
| Tersa Lightshatter | Red | Legendary Creature — Orc Wizard | 10 | done (ETB loot-2; attack conditional random-graveyard-exile impulse via IMPULSE_RANDOM_GRAVEYARD) |
| The Legend of Roku | Red | Enchantment — Saga // Legendary Creature — Avatar | 8 | done |
| Through the Breach | Red | Instant — Arcane | 6 | done |
| Underworld Breach | Red | Enchantment | 5 | done |
| Unholy Heat | Red | Instant | 2 | done |
| Voldaren Epicure | Red | Creature — Vampire | TBD | done (ETB 1 to each opponent + Blood token) |
| Wheel of Fortune | Red | Sorcery | 3 | done |
| Avacyn's Pilgrim | Green | Creature — Human Monk | 10 | done |
| Badgermole Cub | Green | Creature — Badger Mole | done | REUSES Nissa's `manaProductionBonus` seam (whenCreature → +{G}); ETB earthbend animates a target land into a 0/0 Elemental with haste + a +1/+1 counter (terra_shift shape) AND grants it a `looksBack` LEFT_BATTLEFIELD return trigger (bound to the land, filtered to toField∈{graveyard,exile}) that returns it tapped as a fresh plain land — one posthumous fire, auto-swept |
| Baloth Prime | Green | Creature — Beast | 10 | done (NEW stun-counter untap replacement in replaceAction — a MODIFY_ENTITY_COUNTER tapped→false on a permanent with stun>0 peels a stun instead, covering the untap step + any untap effect; NEW entersWithCounters def flag for the six stun; sacrifice-a-land trigger (Tireless Tracker detection) mints a tapped 4/4 Beast + untaps Baloth) |
| Basking Rootwalla | Green | Creature — Lizard | 5 | done |
| Birds of Paradise | Green | Creature — Bird | 2 | done |
| Boseiju, Who Endures | Green | Legendary Land | 4 | done |
| Bristly Bill, Spine Sower | Green | Legendary Creature — Plant Druid | TBD | done (landfall factory + targeted +1/+1 + cultivate counter-doubling) |
| Channel | Green | Sorcery | 10c | done (NEW CHANNEL_MANA special action = a granted player-level mana ability; sorcery registers an untilEndOfTurn 'channel' permission row (alwaysLiveAnchors), the action pays 1 life → adds {C}, shares ACTIVATE_MANA_ABILITY's timing carve-out, repeatable) |
| Delighted Halfling | Green | Creature — Halfling Citizen | 10N | done (4th restricted mana pool `floating_mana_legendary`, narrowest in payPools; any spend on the legendary spell stamps `cantBeCountered`, enforced in targetStackSpell) |
| Elvish Mystic | Green | Creature — Elf Druid | 10 | done |
| Emeritus of Abundance | Green | Creature — Elf Druid // Sorcery | 10 | done (prepare — enters prepared; attack-with-8-lands re-prepare; face = Regrowth, sorcery-speed) |
| Endurance | Green | Creature — Elemental Incarnation | TBD | done (flash/reach, evoke, ETB up-to-one player bottoms graveyard random) |
| Esika's Chariot | Green | Legendary Artifact — Vehicle | 7 | done |
| Eternal Witness | Green | Creature — Human Shaman | TBD | done (optional targeted ETB graveyard→hand) |
| Fanatic of Rhonas | Green | Creature — Snake Druid | TBD | done (eternalize (exile-self graveyard cost → 4/4 black token copy) + availableIf-gated ferocious mana) |
| Fastbond | Green | Enchantment | TBD | done (unlimitedLandDrops flag + self-damage landfall past the first PLAYED land) |
| Force of Vigor | Green | Instant | 1 | done |
| Formidable Speaker | Green | Creature — Elf Druid | 3 | done (ETB discard→creature tutor; untap-another ability) |
| Gaea's Cradle | Green | Legendary Land | 4 | done |
| Generous Ent | Green | Creature — Treefolk | 3 | done (ETB Food token + forestcycling) |
| Green Sun's Zenith | Green | Sorcery | 3 | done |
| Haywire Mite | Green | Artifact Creature — Insect | TBD | done (dies-gain via handleDeath; sacrificeSourceCost now routes creatures through CREATURE_DIED) |
| Hexdrinker | Green | Creature — Snake | 10 | done (level up — sorceryOnly {1} ability adds a `level` counter; a level-driven 7b modifier sets P/T by band; crossing 3 registers protection-from-instants (NEW protection_from_type check on the CAST_SPELL targeting path, keyed on the spell types), crossing 8 registers protection_everything, now honored for permanents not just players) |
| Icetill Explorer | Green | Creature — Insect Scout | TBD | done (extraLandDrops:1 + playLandsFromGraveyard static flags) |
| Ignoble Hierarch | Green | Creature — Goblin Shaman | 10 | done (exalted) |
| Keen-Eyed Curator | Green | Creature — Raccoon Scout | TBD | done (exiled-with tracking via the jailedBy link (never released) + a delirium-shaped +4/+4-trample static) |
| Llanowar Elves | Green | Creature — Elf Druid | 10 | done |
| Malevolent Rumble | Green | Sorcery | TBD | done (dig_bin permanent + Eldrazi Spawn sac-for-C token) |
| Michelangelo, Weirdness to 11 | Green | Legendary Creature — Mutant Ninja Turtle | 10 | done (NEW mutant_might source-anchored replacement — the quantum_draw "that many plus one" shape on a plus1 ADD onto your creature, marked to break the loop; Legendary ⇒ one per player so the single marker is exact; ETB mints a Mutagen artifact token with a sorcery-speed sac→+1/+1 ability) |
| Mole Man, Moloid Master | Green | Legendary Creature — Human Villain | TBD | done (playLandsFromGraveyard + landfall Moloid maker (mill-on-attack token)) |
| Mox Emerald | Green | Artifact | 0 | done |
| Mutagen Man, Living Ooze | Green | Legendary Creature — Ooze Mutant | TBD | done (X Mutagen tokens on entry (reuses Michelangelo's mutagen_token); reduceAbilityCostFor scoped to artifact TOKENS — the ability-cost floor is now OPT-IN (abilityCostFloor), so Mutagen Man drops a {1} token ability to {0} while Zirda/Forensic keep their min-1 clause) |
| Natural Order | Green | Sorcery | 3 | done |
| Nissa, Who Shakes the World | Green | Legendary Planeswalker — Nissa | done | NEW `manaProductionBonus` seam on ACTIVATE_MANA_ABILITY (Forests tap for an additional {G}); +1 = three +1/+1 counters + untap + PERMANENT 0/0-Elemental animation (layer-7b, vigilance/haste, still a land — the Tezzeret-emblem shape); −8 = indestructible-lands emblem (controller-scoped Urborg-aura) + fetch any number of Forests tapped + shuffle |
| Noble Hierarch | Green | Creature — Human Druid | 10 | done (exalted) |
| Oath of Druids | Green | Enchantment | 10 | done (symmetric UPKEEP_BEGAN trigger keyed on payload.playerId — no controller filter; fires only when that player has an opponent controlling more creatures; boolean choice → Black Widow's reveal-until scan puts the first creature onto the battlefield, bins the rest revealed) |
| Once Upon a Time | Green | Instant | 10 | done (first-spell-this-game free method) |
| Ouroboroid | Green | Creature — Plant Wurm | TBD | done (COMBAT_BEGAN: X = its power, counters on each creature you control) |
| Pest Infestation | Green | Sorcery | TBD | done (X targets destroyed + 2X Pest tokens with dies→life trigger) |
| Questing Beast | Green | Legendary Creature — Beast | TBD | done (cantBeBlockedByPowerLE block restriction + combat-damage planeswalker rider; prevention clauses vacuous, text-only) |
| Sandstorm Salvager | Green | Creature — Human Artificer | TBD | done (ETB 3/3 Golem + creature-token pump w/ trample) |
| Satyr Wayfinder | Green | Creature — Satyr | TBD | done (shared dig_bin reveal→hand/graveyard) |
| Scythecat Cub | Green | Creature — Cat | TBD | done (targeted landfall + per-turn resolution ordinal — turn-stamped source counters) |
| Sentinel of the Nameless City | Green | Creature — Merfolk Warrior Scout | TBD | done (ETB-or-attacks Map token) |
| Shifting Woodland | Green | Land | 10 | done (delirium temp full-copy — revertTo cleanup sweep) |
| Six | Green | Legendary Creature — Treefolk | 10 | done (attack trigger = Town Greeter reveal-top-3 + dig_bin filter 'land'; static `grantsRetracePermanents` def flag broadens locateCastableCard's retrace branch — nonland permanent cards retrace during your turn while you control Six, reusing the existing retrace cost = own mana + discard a land) |
| Springheart Nantuko | Green | Enchantment Creature — Insect Monk | 10 | done (bestow seam + landfall may-pay token-copy / else 1/1 Insect) |
| Survival of the Fittest | Green | Enchantment | 3 | done |
| Sylvan Caryatid | Green | Creature — Plant | 10 | done |
| Sylvan Safekeeper | Green | Creature — Human Wizard | TBD | done (sac-a-land cost + grant shroud UEOT) |
| Tireless Tracker | Green | Creature — Human Scout | TBD | done (stacked investigate; sac-a-Clue via ACTIVATE/CAST payloads) |
| Titania, Protector of Argoth | Green | Legendary Creature — Elemental | 10 | done (ETB targeted-trigger land raise + LEFT_BATTLEFIELD land-death Elementals) |
| Town Greeter | Green | Creature — Human Citizen | TBD | done (dig_bin + Town-subtype lifegain) |
| Ursine Monstrosity | Green | Creature — Bear Mutant | TBD | done (combat-start mill + until-EOT self buff (+1/+1 per graveyard type, indestructible, mustAttack)) |
| Vaultborn Tyrant | Green | Creature — Dinosaur | TBD | done (power-4+ ETB gain/draw + dies → layer-4 artifact token copy) |
| Vengevine | Green | Creature — Elemental | TBD | done (graveyard-resident inherited trigger + creature_spells_cast_this_turn ordinal) |
| Woodfall Primus | Green | Creature — Treefolk Shaman | 10 | done (persist via handleDeath: return with plus1:-1 if died with none; targeted ETB destroy via targetsPending ability + choice; persist-return re-fires the ETB) |
| Worldspine Wurm | Green | Creature — Wurm | 10 | done (trample; handleDeath mints three 5/5 trample Wurms; shuffle-home via existing shuffleBackToLibrary replacement — death tokens fire before the redirected move, no new machinery) |
| Yavimaya, Cradle of Growth | Green | Legendary Land | 6 | done |
| Aang, Swift Savior | Azorius | Legendary Creature — Human Avatar Ally // Legendary Creature — Avatar Spirit Ally | 10 | done (airbend incl. SPELLS via SPELL_COUNTERED-to-exile + standing {2} grant; waterbend {8} transform to Aang and La) |
| Celestial Colonnade | Azorius | Land | 6 | done |
| Flooded Strand | Azorius | Land | 3 | done |
| Fractured Identity | Azorius | Sorcery | TBD | done (exile nonland permanent; opponent gets a copy-token via Esika overrides) |
| Hallowed Fountain | Azorius | Land — Plains Island | 4 | done |
| Meticulous Archive | Azorius | Land — Plains Island | 4 | done |
| No More Lies | Azorius | Instant | TBD | done (counter-unless-pay-3, unpaid exiles via postPayOrCounter counterToZone) |
| Seachrome Coast | Azorius | Land | 4 | done |
| Shorikai, Genesis Engine | Azorius | Legendary Artifact — Vehicle | 7 | done |
| Spider-Woman, Stunning Savior | Azorius | Legendary Creature — Spider Human Hero | TBD | done (opponentsPermanentsEnterTapped static, scanned at the enterBattlefield chokepoint) |
| Talisman of Progress | Azorius | Artifact | 10 | done (talisman factory) |
| Teferi, Hero of Dominaria | Azorius | Legendary Planeswalker — Teferi | 10 | done (+1 delayed end-step untap row; −3 tuck via moveEntity index 2; −8 draw-exile emblem) |
| Teferi, Time Raveler | Azorius | Legendary Planeswalker — Teferi | 9 | done (prohibitCast + sorceries_flash permission row) |
| Tundra | Azorius | Land — Plains Island | 4 | done |
| Arid Mesa | Boros | Land | 3 | done |
| Elegant Parlor | Boros | Land — Mountain Plains | 4 | done |
| Figure of Destiny | Boros | Creature — Kithkin | 10 | done (staged self-upgrade — direct reuse of Figure of Fable: a stage counter drives one always-on 7b P/T+subtype modifier; stage-gated abilities; Avatar stage registers a flying+first-strike grant) |
| Forth Eorlingas! | Boros | Sorcery | 10 | done (X 2/2 trample+haste Knights + a delayed until-EOT trigger that crowns you when your creatures deal combat damage to a player; fixed becomeMonarch batch-safety — crown_steal is now a standing rule seeded at construction, so simultaneous crownings no longer double-add crown_steal_row) |
| Inspiring Vantage | Boros | Land | 4 | done |
| Otharri, Suns' Glory | Boros | Legendary Creature — Phoenix | done | experience counters (per-player persistent, wired like energy) + tapped-and-attacking Rebel swarm (count = post-increment experience) + graveyard recursion (activateFromGraveyard, NEW `tapPermanents` cost — tap an untapped Rebel) returning Otharri tapped |
| Phlage, Titan of Fire's Fury | Boros | Legendary Creature — Elder Giant | 5 | done |
| Plateau | Boros | Land — Mountain Plains | 4 | done |
| Sacred Foundry | Boros | Land — Mountain Plains | 4 | done |
| Sunbaked Canyon | Boros | Land | 4 | done |
| Talisman of Conviction | Boros | Artifact | 10 | done |
| Zirda, the Dawnwaker | Boros | Legendary Creature — Elemental Fox | 10 | done (maindeck-only; foldAbilityCostReduction static, one-mana floor) |
| Baleful Strix | Dimir | Artifact Creature — Bird | 2 | done |
| Creeping Tar Pit | Dimir | Land | 6 | done |
| Darkslick Shores | Dimir | Land | 4 | done |
| Fallen Shinobi | Dimir | Creature — Zombie Ninja | 10 | done (ninjutsu seam = NINJUTSU action; heist = impulse-exile 2 + free-play) |
| Kaito, Bane of Nightmares | Dimir | Legendary Planeswalker — Kaito | 10 | done (ninjutsu; conditional becomes-creature CDA; +1 Ninja-anthem emblem; 0 surveil+draw via life_lost_this_turn; −2 tap+2 stun) |
| Master of Death | Dimir | Creature — Zombie Wizard | TBD | done (shared surveil_bin + graveyard-resident inherited upkeep trigger, pay 1 → hand) |
| Polluted Delta | Dimir | Land | 3 | done |
| Psychic Frog | Dimir | Creature — Frog | TBD | done (stacked combat-damage draw + discard/exile-gy cost abilities) |
| Superior Spider-Man | Dimir | Legendary Creature — Spider Human Hero | 10 | done (Phantasmal Image two-step: ETB choice → becomeCopyOf (NEW opts: keepName/power/toughness/addSubtypes) of a graveyard creature card, then exile it; copies from GRAVEYARD not battlefield) |
| Talisman of Dominance | Dimir | Artifact | 10 | done |
| Undercity Sewers | Dimir | Land — Island Swamp | 4 | done |
| Underground Sea | Dimir | Land — Island Swamp | 4 | done |
| Watery Grave | Dimir | Land — Island Swamp | 4 | done |
| Alpha Deathclaw | Golgari | Creature — Lizard Mutant | 10 | done (Monstrosity 4 = a `monstrous` boolean latch + four +1/+1 counters, gated once; enter-OR-becomes-monstrous destroy shares the Woodfall targetsPending-ability+choice via a uniq disambiguator — ETB passes its firing index, the monstrosity resolution passes its own instance id) |
| Bayou | Golgari | Land — Swamp Forest | 4 | done |
| Blooming Marsh | Golgari | Land | 4 | done |
| Deathrite Shaman | Golgari | Creature — Elf Shaman | 10N | done (all three abilities are STACK abilities — the first targets a graveyard card so per CR 605.1a it's not a mana ability; "add one mana of any color" is the shared resolution-time color pick; graveyard targets reuse the reanimation validator, unenumerated) |
| Grist, the Hunger Tide | Golgari | Legendary Planeswalker — Grist | 9 | done (types ['creature','planeswalker'] + battlefield `pw_only` layer-4 strip) |
| Hogaak, Arisen Necropolis | Golgari | Legendary Creature — Avatar | 10N | done (convoke pays generic OR a colored/hybrid pip of the creature's color — beyond delve/improvise's generic-only; cantSpendMana forces convoke+delve to cover the whole {5}{B/G}{B/G}; castable from graveyard) |
| Overgrown Tomb | Golgari | Land — Swamp Forest | 4 | done |
| Pillage the Bog | Golgari | Sorcery | 10 | done (plot — free later-turn recast; dig 2×lands, one to hand, rest bottomed in RANDOM order via `shuffleFieldAction`) |
| Tear Asunder | Golgari | Instant | 10 | done (kicker) |
| Underground Mortuary | Golgari | Land — Swamp Forest | 4 | done |
| Verdant Catacombs | Golgari | Land | 3 | done |
| Vicious Rivalry | Golgari | Sorcery | TBD | done (pay-X-life additional cost + MV≤X board wipe) |
| Wastewood Verge | Golgari | Land | 4 | done |
| Witherbloom Apprentice | Golgari | Creature — Human Druid | TBD | done (magecraft CAST_SPELL drain; cast-only, as prowess) |
| Bloodbraid Challenger | Gruul | Creature — Elf Berserker | 5 | done (CASCADE — cast-executor rider + shared cascade choice; escape) |
| Commercial District | Gruul | Land — Mountain Forest | 4 | done |
| Copperline Gorge | Gruul | Land | 4 | done |
| Manamorphose | Gruul | Instant | 10 | done (hybrid + fixing) |
| Minsc & Boo, Timeless Heroes | Gruul | Legendary Planeswalker — Minsc | 9 | done (upkeep/ETB Boo; legend rule culls extras) |
| Orcish Lumberjack | Gruul | Creature — Orc | TBD | done (sacrificePermanent mana-ability rider; four R/G combination keys) |
| Stomping Ground | Gruul | Land — Mountain Forest | 4 | done |
| Taiga | Gruul | Land — Mountain Forest | 4 | done |
| Territorial Kavu | Gruul | Creature — Kavu | TBD | done (domain */* layer-7a CDA + modal attack trigger: loot or exile-from-graveyard) |
| Thornspire Verge | Gruul | Land | 4 | done |
| Vibrance | Gruul | Creature — Elemental Incarnation | 3 | done (pipsSpent stamp — per-mode ETB gates on RR/GG paid) |
| Wooded Foothills | Gruul | Land | 3 | done |
| Wrenn and Six | Gruul | Legendary Planeswalker — Wrenn | 9 | done (−7 = permanent player-anchored `retrace` permission row) |
| Dack Fayden | Izzet | Legendary Planeswalker — Dack | 6 | done |
| Expressive Iteration | Izzet | Sorcery | 10 | done |
| Flame of Anor | Izzet | Instant | TBD | done (choose-one-or-two-if-Wizard modal via optionalCosts max 2 + validateOptions gate) |
| Lutri, the Spellchaser | Izzet | Legendary Creature — Elemental Otter | 10 | done (maindeck-only; flash + entry copy with retarget) |
| Pinnacle Emissary | Izzet | Artifact Creature — Robot | 10 | done (warp {U/R}; artifact-cast Drone token via SPELL_CAST watcher) |
| Riverpyre Verge | Izzet | Land | 4 | done |
| Saheeli, Sublime Artificer | Izzet | Legendary Planeswalker — Saheeli | 10 | done (Servo trigger + temp-copy −2 with cleanup revert) |
| Scalding Tarn | Izzet | Land | 3 | done |
| Spirebluff Canal | Izzet | Land | 4 | done |
| Steam Vents | Izzet | Land — Island Mountain | 4 | done |
| Talisman of Creativity | Izzet | Artifact | 10 | done |
| Third Path Iconoclast | Izzet | Creature — Human Monk | TBD | done (CAST_SPELL → stacked Soldier-token ability, Doomed Traveler pattern) |
| Thundering Falls | Izzet | Land — Island Mountain | 4 | done |
| Traumatic Critique | Izzet | Instant | TBD | done (X damage any target + draw-two-discard-one loot) |
| Vivi Ornitier | Izzet | Legendary Creature — Wizard | done | dynamic-amount + chooseable-split mana ability: NEW payload-aware `producesDynamic` reads `payload.uCount` (X=power split across U/R); NEW `oncePerTurn` mana-ability latch + your-turn-only via `availableIf`, excluded from auto-plan; noncreature-cast trigger grows power (+1/+1) and pings each opponent |
| Volcanic Island | Izzet | Land — Island Mountain | 4 | done |
| Bleachbone Verge | Orzhov | Land | 4 | done |
| Cloak and Dagger, Entwined | Orzhov | Legendary Creature — Human Hero | TBD | done (dual-zone jail — hand OR creature, jailedFrom routes the release) |
| Concealed Courtyard | Orzhov | Land | 4 | done |
| Godless Shrine | Orzhov | Land — Plains Swamp | 4 | done |
| Lingering Souls | Orzhov | Sorcery | 5 | done |
| Lurrus of the Dream-Den | Orzhov | Legendary Creature — Cat Nightmare | 10 | done (maindeck-only per user decision — companion-zone cast awaits a sideboard concept; 'dreamden' once-per-turn graveyard recast live) |
| Marsh Flats | Orzhov | Land | 3 | done |
| Scrubland | Orzhov | Land — Plains Swamp | 4 | done |
| Shadowy Backstreet | Orzhov | Land — Plains Swamp | 4 | done |
| Tidehollow Sculler | Orzhov | Artifact Creature — Zombie | 5 | done (hand-exile jail, mandatory; returns to hand on leave) |
| Vindicate | Orzhov | Sorcery | 10 | done |
| Badlands | Rakdos | Land — Swamp Mountain | 4 | done |
| Blackcleave Cliffs | Rakdos | Land | 4 | done |
| Blazemire Verge | Rakdos | Land | 4 | done |
| Blood Crypt | Rakdos | Land — Swamp Mountain | 4 | done |
| Bloodstained Mire | Rakdos | Land | 3 | done |
| Bloodtithe Harvester | Rakdos | Creature — Vampire | TBD | done (ETB Blood token + sorcery-speed sac → -2×Blood/-2×Blood) |
| Carnage Interpreter | Rakdos | Creature — Devil Detective | TBD | done (ETB discard-hand + investigate 4 (existing Clue mint); conditional self-static +2/+2 & menace while hand ≤1, the Kaito-CDA aura-on-self shape; hybrid {B/R}{B/R} cost) |
| Carnage, Crimson Chaos | Rakdos | Legendary Creature — Symbiote Villain | 10 | done (Mayhem = graveyardCasting gated on NEW discardedOnTurn stamp (hand→graveyard at the arrival chokepoint), no exile; targeted ETB reanimate MV≤3 grants mustAttack via keyword counter + a dynamicOnly sac-on-combat-damage trigger bound to the returned creature) |
| Fire Covenant | Rakdos | Instant | TBD | done (pay-X-life additional cost + Fury divided-damage choice) |
| Kolaghan's Command | Rakdos | Instant | TBD | done (choose-two modal; reclaim/discard/destroy/bolt) |
| Raucous Theater | Rakdos | Land — Swamp Mountain | 4 | done |
| Arwen, Mortal Queen | Selesnya | Legendary Creature — Elf Noble | 10 | done (numeric keyword counters — hasKeyword now folds a positive `<keyword>Counter` count so removeSourceCounter can spend it; ETB sets an indestructible counter, ability {1}+remove-it grants indestructible-EOT + a +1/+1 and lifelink counter to another creature and to Arwen) |
| Brightglass Gearhulk | Selesnya | Artifact Creature — Construct | 3 | done (ETB up-to-two filtered tutor-to-hand, reveal + shuffle) |
| Figure of Fable | Selesnya | Creature — Kithkin | 10 | done (stage counter + 7b staged stats/subtypes; Avatar = hexproof + cantBeBlocked + protection_from_players damage row) |
| Horizon Canopy | Selesnya | Land | 4 | done |
| Lush Portico | Selesnya | Land — Forest Plains | 4 | done |
| Okoye, Mighty and Adored | Selesnya | Legendary Creature — Human Warrior Hero | 10 | done (ETB monarch; combat counter + this-turn attacks-the-monarch double-strike row) |
| Razorverge Thicket | Selesnya | Land | 4 | done |
| Savannah | Selesnya | Land — Forest Plains | 4 | done |
| Temple Garden | Selesnya | Land — Forest Plains | 4 | done |
| Torsten, Founder of Benalia | Selesnya | Legendary Creature — Human Soldier | TBD | done (ETB multi-select dig-to-hand, rest bottom random; dies → seven 1/1 white Soldiers) |
| Windswept Heath | Selesnya | Land | 3 | done |
| Botanical Sanctum | Simic | Land | 4 | done |
| Breeding Pool | Simic | Land — Forest Island | 4 | done |
| Hedge Maze | Simic | Land — Forest Island | 4 | done |
| Misty Rainforest | Simic | Land | 3 | done |
| Nadu, Winged Wisdom | Simic | Legendary Creature — Bird Wizard | done | global trigger on Nadu (Leovold event set SPELL_CAST/ACTIVATE_ABILITY/ABILITY_TARGETED, no opponent filter) over each DISTINCT targeted creature you control under a per-creature `activations_nadu` twice-per-turn latch: reveal top (land → battlefield via enterBattlefield, else → hand); multiple targets consume deck[i] by qualifying index |
| Oko, Thief of Crowns | Simic | Legendary Planeswalker — Oko | 6 | done |
| Talisman of Curiosity | Simic | Artifact | 10 | done |
| Tamiyo, Collector of Tales | Simic | Legendary Planeswalker — Tamiyo | 10c | DONE (capability B, pure DSL — no src/game touched). Static "opponents' spells/abilities can't cause YOU to discard/sacrifice" split in two: (1) DISCARD — new optional `causedBy` on `DISCARD_CARD`, stamped ONLY at opponent-forced sites (Duress/Hymn/Mind Twist/coercion + symmetric wheels/Balance/Liliana +1/Archon/Memory Jar), all self-discards omit it; a source-anchored `no_forced_discard_sac` MTG_REPLACEMENTS row (def `replacements`, Leovold shape → auto-registers on entry, auto-sweeps on leave, protected player read LIVE as source's controller) returns `[]` when `causedBy ?? playerId` is an opponent of the protected player. (2) SACRIFICE — consolidated `forceSacrifice(state, victim, {causer,mode,qualifies,uniq})` (utils.ts) that Sheoldred's Edict + Liliana −2 route through, and a shared `canForceSacrifice`/`forcedActionShielded` guard the bespoke edicts (Liliana −6, Ajani −4, Emrakul annihilator, Portal to Phyrexia, Archon, Balance) consult; own-cost sacrifice (`payment.sacrifice`) NEVER gated. +1 `name_a_card` choice (validates nonland vs `getMtgDsl().cards`, dig top 4, match→hand/rest→graveyard); −3 Regrowth (own graveyard→hand). Behavior-preserving (every gate no-ops without a live row; goldens unchanged). See docs/patterns.md "Causer-provenance protection". |
| Tropical Island | Simic | Land — Forest Island | 4 | done |
| Uro, Titan of Nature's Wrath | Simic | Legendary Creature — Elder Giant | 5 | done |
| Waterlogged Grove | Simic | Land | 4 | done |
| Wistfulness | Simic | Creature — Elemental Incarnation | TBD | done (pipsSpent stamp — per-mode ETB gates on GG/UU paid) |
| Atraxa, Grand Unifier | Multicolor | Legendary Creature — Phyrexian Angel | TBD | done (ETB reveal top 10, per-card-type pick to hand via explicit type→card assignment, rest bottom random) |
| Fabled Passage | Multicolor | Land | 3 | done |
| Indatha Triome | Multicolor | Land — Plains Swamp Forest | 4 | done |
| Jetmir's Garden | Multicolor | Land — Mountain Forest Plains | 4 | done |
| Ketria Triome | Multicolor | Land — Forest Island Mountain | 4 | done |
| Leovold, Emissary of Trest | Multicolor | Legendary Creature — Elf Advisor | 9 | done (draw_limit shared with Narset + target-tax trigger) |
| Loot, the Pathfinder | Multicolor | Legendary Creature — Beast Noble | 10 | done (exhaust — once-ever latches) |
| Mana Confluence | Multicolor | Land | 4 | done |
| Multiversal Passage | Multicolor | Land | 6 | done |
| Omnath, Locus of Creation | Multicolor | Legendary Creature — Elemental | TBD | done (per-turn resolution ordinal — gain 4 / add RGWU / burn 4) |
| Prismatic Vista | Multicolor | Land | 3 | done |
| Raffine's Tower | Multicolor | Land — Plains Island Swamp | 4 | done |
| Raugrin Triome | Multicolor | Land — Island Mountain Plains | 4 | done |
| Relic of Sauron | Multicolor | Artifact | TBD | done (six U/B/R pair combination keys + draw-2-discard-1 outlet) |
| Savai Triome | Multicolor | Land — Mountain Plains Swamp | 4 | done |
| Spara's Headquarters | Multicolor | Land — Forest Plains Island | 4 | done |
| Starting Town | Multicolor | Land — Town | 4 | done |
| Thopter Foundry | Multicolor | Artifact | 7 | done |
| Together as One | Multicolor | Sorcery | TBD | done (Converge X=colorsSpent; two-target draw/burn/life) |
| Xander's Lounge | Multicolor | Land — Island Swamp Mountain | 4 | done |
| Zagoth Triome | Multicolor | Land — Swamp Forest Island | 4 | done |
| Ziatora's Proving Ground | Multicolor | Land — Swamp Mountain Forest | 4 | done |
| Agatha's Soul Cauldron | Colorless | Legendary Artifact | 10 | done (cross-card activated-ability grafting, fully DSL, no src/game). Clause 3 = a `{T}` ability targeting ANY graveyard card → exile stamped `exiledWith:<cauldronId>` + a Faebloom reflexive "+1/+1 on target creature you control" (only when a creature card was exiled AND a recipient exists). Clause 2 (the graft) is resolution-time, not a stored effect: `cauldronDonorTemplates`/`isCauldronGraftRecipient` (utils.ts) drive ACTIVATE_ABILITY (an optional `grantedFrom` donor template threaded through enumerate/guard/execute, resolving the ability via `abilityTemplateId(donor,key)` with the RECIPIENT as source) and `manaOptionsFor` (folds donor `producesMana`/`manaAbilities` as `graft_<donor>_<k>` keys — so granted mana abilities activate AND auto-plan as payment sources with zero other changes). Clause 1 = `spendAnyColorForAbility` + `spendAsAnyColor` (colored pips → generic, the payment-equivalent) applied to a creature-you-control's ability cost. All three gate on controlling a live Cauldron → inert for every other card, goldens byte-unchanged. See docs/patterns.md "Cross-card ability grafting" + the activated-ability authoring convention. |
| Ancient Tomb | Colorless | Land | 4 | done |
| Basalt Monolith | Colorless | Artifact | 0 | done |
| Bazaar of Baghdad | Colorless | Land | 3 | done |
| Black Lotus | Colorless | Artifact | 1 | done |
| Blightsteel Colossus | Colorless | Artifact Creature — Phyrexian Golem | 10 | done (infect/poison + printed shuffle-home replacement) |
| Candelabra of Tawnos | Colorless | Artifact | 10N | done (first X-cost ACTIVATED ability; ACTIVATE_ABILITY resolves the {X} pip via resolveManaCost, and `xTargets` binds targets.length===x at activation) |
| Chromatic Star | Colorless | Artifact | 10 | done (paid mana ability + LEFT_BATTLEFIELD death draw) |
| Chrome Mox | Colorless | Artifact | done | imprint — ETB "may exile a nonartifact nonland card"; stamps its colors onto `imprintedColors` string counter; the mana ability is the Mox-Opal 5-key `availableIf` shape gated on the imprint (empty imprint → dead rock) |
| City of Traitors | Colorless | Land | 4 | done |
| Coalition Relic | Colorless | Artifact | TBD | done (any-color tap + charge ability + MAIN1 charge→chosen-colors choice) |
| Coveted Jewel | Colorless | Artifact | TBD | done (ETB draw 3; any-one-color mana; unblocked-attack steal via combat-damage predicate, batch-safe by lowest-id attacker) |
| Currency Converter | Colorless | Artifact | TBD | done (DISCARD_CARD trigger (first proven) exiles-with via jailedBy + {T} cash-out to Treasure/Rogue token) |
| Dismember | Colorless | Instant | 1 | done |
| Emrakul, the Aeons Torn | Colorless | Legendary Creature — Eldrazi | 10c | DONE. `uncounterable:true`; "when you cast this spell → extra turn" = `extraTurnOnCast` cast-rider def-flag (copyOnSecondSpell slot) doing `extra_turns +1`; flying; annihilator 6 = DECLARE_ATTACKERS trigger → `annihilate` multi-select choice posted to the defending player (min(6,permanents), any type); "protection from colored SPELLS" = NEW `protection_from_colored_spells` permission row (keyed to "source is a colored SPELL" — targeting via `sourceTypes !== undefined`, damage via `(instant||sorcery) && colored`, so colored CREATURE combat damage still lands). "Put into a graveyard from ANYWHERE → shuffle graveyard into library" is a genuine TRIGGER implemented via **capability A** (event-scoped self-trigger liveness): `shuffle_home` authored as ordinary `on:'CARD_PUT_INTO_GRAVEYARD'` trigger gated on `payload.entityId===self`; `collectBuriedGraveyardTriggers` (mtg/index.ts companion pass) fires the just-buried card's own entry-trigger through apnap — respondable, so reanimation-in-response pulls Emrakul out before the shuffle resolves. See docs/patterns.md "Self-graveyard-entry TRIGGER". |
| Everflowing Chalice | Colorless | Artifact | 10 | done (multikicker charges) |
| Expedition Map | Colorless | Artifact | 3 | done |
| Grim Monolith | Colorless | Artifact | 0 | done |
| Kaldra Compleat | Colorless | Legendary Artifact — Equipment | 7 | done |
| Karn, Scion of Urza | Colorless | Legendary Planeswalker — Karn | 10 | done (+1 opponent-judged split with silver stamps; −1 reclaim; −2 Urza-Saga Construct) |
| Krang, Utrom Warlord | Colorless | Legendary Artifact Creature — Utrom Robot | TBD | done (self + aura keyword grant to your other artifact creatures) |
| Lavaspur Boots | Colorless | Artifact — Equipment | 10 | done (ward {1} grant — THE WARD PATTERN) |
| Library of Alexandria | Colorless | Land | 4 | done |
| Lightning Greaves | Colorless | Artifact — Equipment | 7 | done |
| Lion's Eye Diamond | Colorless | Artifact | 1 | done |
| Lotus Petal | Colorless | Artifact | 1 | done |
| Mana Crypt | Colorless | Artifact | 10 | done (seeded coin flip via GENERATE_RANDOM continuation) |
| Mana Vault | Colorless | Artifact | 10 | done (skipsUntap + upkeep rewind choice + DRAW_STEP_BEGAN burn) |
| Manifold Key | Colorless | Artifact | 0 | done |
| Memory Jar | Colorless | Artifact | 10 | done (hand swap + end-step restoration row) |
| Mind Stone | Colorless | Artifact | 10 | done |
| Mishra's Bauble | Colorless | Artifact | 10 | done (peek + delayed next-upkeep draw row) |
| Mishra's Workshop | Colorless | Land | 10 | done (artifact-restricted pool — payPools three-pool payment) |
| Mox Diamond | Colorless | Legendary Artifact | done | entry-replacement that can PREVENT its own entry — `resolveSpell` override posts a discard-a-land `pay` choice (Mox lingers on the stack under the choice-freeze); keep → battlefield (never touches graveyard), decline/no-land → graveyard; any-color 5-key mana |
| Mox Opal | Colorless | Legendary Artifact | TBD | done (metalcraft any-color via manaAbility availableIf) |
| Myr Battlesphere | Colorless | Artifact Creature — Myr Construct | TBD | done (ETB four Myr; attack trigger posts a tap-any-number-of-Myr choice → +X/+0 UEOT (magnitude-carrying registerModifier) + X damage to the attack objective (attackTarget ‖ defender)) |
| Nettlecyst | Colorless | Artifact — Equipment | 7 | done |
| Palantír of Orthanc | Colorless | Legendary Artifact | done | end-step trigger (+1 influence + scry 2), then the sole opponent's `oracle` choice: let you draw, or you mill X (= live influence) and they lose life = total MV milled. Two SEQUENTIAL choices (scry resolver posts oracle) so scry reorders before the mill reads the deck top |
| Pentad Prism | Colorless | Artifact | done | Sunburst via the EXISTING `tracksColorsSpent` machinery (per-card `resolveSpell` places `colorsSpent` charge counters on entry) + charge-for-any-color mana ability: Birds-of-Paradise 5-key shape on the NEW `removeCounter` mana-ability cost, `noTap` |
| Phyrexian Metamorph | Colorless | Artifact Creature — Phyrexian Shapeshifter | 6 | done |
| Portal to Phyrexia | Colorless | Artifact | TBD | done (ETB opponents sac three of their choice; upkeep reanimation under your control + Phyrexian layer-4 rider) |
| Retrofitter Foundry | Colorless | Artifact | TBD | done (four abilities: {3} untap-self, {2}{T} Servo, {1}{T}+sac-Servo Thopter, {T}+sac-Thopter Construct; new colorless vanilla thopter_colorless_token + construct_4_4_token, reuses servo_token) |
| Sensei's Divining Top | Colorless | Artifact | 3 | done |
| Shadowspear | Colorless | Legendary Artifact — Equipment | 7 | done |
| Skullclamp | Colorless | Artifact — Equipment | 7 | done |
| Smuggler's Copter | Colorless | Artifact — Vehicle | 7 | done |
| Sol Ring | Colorless | Artifact | 0 | done |
| Soul-Guide Lantern | Colorless | Artifact | TBD | done (ETB targeted graveyard exile + two sac abilities) |
| Strip Mine | Colorless | Land | 4 | done |
| Sword of the Meek | Colorless | Artifact — Equipment | 7 | done |
| Tezzeret, Cruel Captain | Colorless | Legendary Planeswalker — Tezzeret | 10 | done (artifact-ETB loyalty; 0 untap+counter; −3 tutor; −7 Robot emblem with layer-4 animation) |
| The Mightstone and Weakstone | Colorless | Legendary Artifact — Powerstone | TBD | done (ETB modal draw-2 / −5/−5; restricted {C}{C} — meld not modeled) |
| The One Ring | Colorless | Legendary Artifact | 10 | done (cast-gated protection-from-everything row; burden draws/bite) |
| Triplicate Titan | Colorless | Artifact Creature — Golem | TBD | done (dies → three keyworded Golem tokens) |
| Ugin, Eye of the Storms | Colorless | Legendary Planeswalker — Ugin | 10c | DONE (cards.ts `ugin_eye_of_the_storms`). Both exile triggers share `postUginColoredExile` (utils.ts) → the declinable `exile_colored` targeted ability + `aim` choice (She-Hulk shape: `stampTriggerTargets` on a hit, `removeEntity` the pending mint on decline; colorless targets rejected via `cardColors(b).length===0`). Battlefield `on:'SPELL_CAST'` trigger gated colorless-cast + controller. Cast trigger = NEW `exileColoredOnCast` def-flag rider in CAST_SPELL execute (the storm/cascade slot, actions.ts) — inert for every other card ⇒ golden-neutral. +2 gain 3 life + draw; 0 `floating_mana += 'CCC'`; −11 multi-select `tutor` search (any number of colorless nonland cards) → exile w/ `grantedCastCost:'0'` impulse stamps → shuffle. Tests: mtg.test.ts "Ugin, Eye of the Storms" (9, incl. BATCHED two-firings-one-cast). |
| Umezawa's Jitte | Colorless | Legendary Artifact — Equipment | 7 | done |
| Urza's Bauble | Colorless | Artifact | 10 | done (seeded random hand peek + delayed draw) |
| Urza's Saga | Colorless | Enchantment Land — Urza's Saga | 8 | done |
| Walking Ballista | Colorless | Artifact Creature — Construct | TBD | done (enters-with-X counters at entry + {4}-grow / remove-counter ping) |
| Wasteland | Colorless | Land | 4 | done |
| Zuran Orb | Colorless | Artifact | 1 | done |

_Wave distribution: 0: 9, 1: 20, 10: 144, 2: 20, 3: 42, 4: 70, 5: 22, 6: 16, 7: 17, 8: 14, 9: 14, TBD: 152._
