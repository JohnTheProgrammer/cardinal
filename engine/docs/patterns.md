# Cross-DSL Pattern Catalog

**Read this before concluding a mechanism doesn't exist.** This file is the
index of established patterns: engine seams, shared helpers, and the reference
client for each — the card or system that proves the pattern and is the model
to copy. It exists because surveys of one DSL keep missing machinery that
lives in another (a 2026-07 capability survey of `dsls/mtg/` reported "no
replacement effects" while Hearthstone's Divine Shield had been running on the
engine-level replacement seam the whole time).

Maintenance rules:

- **Establish or extend a pattern → update this file in the same commit.**
- **Two DSLs need the same shape → promote it to `src/dsls/shared.ts`** (the
  CLAUDE.md two-gate rule) and repoint the entry here.
- Entries use stable symbol names, not line numbers. `grep -n` the symbol.

---

## 1. Engine seams (`src/engine/`)

Hooks the engine owns; every DSL fills them. Zero game knowledge inside.

| Seam | Where | What |
| --- | --- | --- |
| Dispatch lifecycle | `engine.ts` (spec §3, §4.1a) | Actions guard/execute; siblings compute against one snapshot, apply serially (THE SIMULTANEITY LAW). Dependent sequences are continuation chains. |
| Settle & SBAs | `GameDefinition.onStateSettled(state, recentActions)` | Runs after each batch until quiescent; where death sweeps / game-over checks live. |
| **Replacement interception** | `GameDefinition.replaceAction` → `ReplacementResult` (`types.ts`; loop in `engine.ts`) | Every pending action is offered to the DSL for rewriting *before* execution. The intercepted action is journaled but not executed. Wire it to `resolveReplacements` (§2 below) — never hand-roll dispatch. |
| Pending choices | spec §9 (THE TOTALITY LAW) | Dispatch freeze until `SUBMIT_CHOICE`. Every choice must have a satisfiable answer. Helpers in shared.ts: `pendingChoice`, `postChoice`, `createSubmitChoiceAction`. |
| Randomness | `generateRandom` / `shuffleField` actions (spec §RNG) | Seed+nonce, continuation-passing. Selection semantics (pick/weighting) are DSL code over the `int` primitive — the engine never carries your arrays. `SHUFFLE_FIELD` takes an optional `entityIds` subset: permute only those entities' positions in place (Narset's random-order bottoming; ids absent from the field are ignored). |
| Action enumeration | `ActionDefinition.enumerate`, choice `enumerateAnswers`, `availableActions` | All player-facing affordances flow from here to clients via `SeatUpdate.actions`. Guard ≡ enumeration parity is tested (`enumeration.test.ts`, `ga-enumeration.test.ts`). |
| Setup→play gate | `GameDefinition.setup.shouldAdvance`; phase `onExit` draining | Hook actions resolve under the state they were declared for. Don't hand-roll clock deferrals. |
| Phase successor routing | `PhaseDefinition.next(state)` → phase id \| null (consulted by `advancePhase`, `engine.ts`; tests `phase-routing.test.ts`) | State-derived IN-TURN transition (no turn-wrap bookkeeping) overriding the turn's phase order; null = default order. Enables DETACHED phases — declared in `dsl.phases`, absent from every turn list — for re-entrant subroutines. The hook is static rules text; its inputs are ordinary counters/fields written by executes (never mutate the DSL). Routing to an unknown id, or advancing a detached phase with no route, throws. Reference clients: GA combat steps (`grand-archive/phases.ts`, `COMBAT_PHASE`); MTG first-turn draw-step skip (CR 103.8a). |
| Typed action constructors | `engine/actions.ts` (`moveEntity`, `addEffect`, `modifyEntityCounter`, …) | Always build engine actions through these, never object literals. DSL code goes one level further: it writes counters/zones through its game's `writes.ts` facade (`typedModifyCounter`, id- AND value-typed), never the raw engine constructor — see §7 Structural conventions. |
| Entity & effect counter bags | `HydratedEntity.counters` / `Effect.counters` (`engine/types.ts`, `EntityCounterValue`) | THE engine-stores/DSL-interprets contract: the engine owns the opaque scalar bag (MODIFY_ENTITY_COUNTER writes entities; effect bags are written ONCE at ADD_EFFECT, no mutation action); each DSL narrows the bag with its own schema (`MtgInstanceCounters`, …). Per-PLAYER counters are different: they stay declared via `dsl.counters` (clients need names/initials). |
| Card-type prototype merge | `getBehaviorByTemplateId` (`engine/utility.ts`) | A def's `types: string[]` (primary first) merges each `dsl.cardTypes[t]` prototype in order, own def last; scalar `type` is the single-type shorthand (HS/GA use it). MTG uses `types` exclusively — rules predicates via `hasCardType`/`isPermanent`, display/frame via `primaryType`, never `types[0]` comparisons (mtg/types.ts). |
| Redaction boundary | `playerView` / `playerDelta`; `src/session/` | Seats only ever see redacted, JSON-round-tripped output. Nothing in `session/` hands a seat full truth. |

## 2. The unified effect store (`state.effects`)

One store, three kinds, all **key-addressed into per-game registries — data
references behavior by key, never by closure** (spec §2.3; this invariant is
what keeps a future declarative card language possible).

| Kind | Direction | Shared machinery | Reference client |
| --- | --- | --- | --- |
| `trigger` | push (event → actions) | `collectTriggerFirings` / `fireTriggers`, APNAP ordering (`emitApnapTriggerSteps`, `createOrderTriggersChoice`), auto-registration `registerEntityEffects`, lifecycle `sweepEffects` / `settleEffects` + `isExpired` | MTG Brineborn Cutthroat; HS/GA triggers throughout |
| `modifier` | pull (fold at read) | `foldStatModifiers`, `modifierAppliesTo`; DSL stat readers (`calculatePower` etc.) do the fold | MTG Tempest/Haughty Djinn (`staticAbilities` auto-registers self-targeting modifiers); MTG `plus1` counters apply after the fold (layer 7d) |
| `replacement` | intercept (rewrite pending action) | `ReplacementBehavior` + `resolveReplacements` (walks `kind:'replacement'` in `order`; first taker wins; ties by registration index — the seam for MTG's "affected player chooses") | **HS Divine Shield**: `divineShieldEffect` + `HS_REPLACEMENTS` in `hearthstone/utils.ts`; effect presence *is* the shield, `REMOVE_EFFECT` delta is the client's pop animation. **MTG**: `MTG_REPLACEMENTS` (mtg/utils.ts) — `exile_on_death` (Obliterating Bolt) rewrites CREATURE_DIED's destination and consumes itself; SBAs/executors always emit plain graveyard deaths and never compute destinations. Turn-bound replacement expiry lives in the cleanup phase (behaviors aren't card-hosted, so no `untilEndOfTurn` flag reaches them). |

To add a replacement effect: one entry in the game's `*_REPLACEMENTS`
registry + an `addEffect` at the right moment. Never a conditional in an
executor. **Observable prevention**: a replacement that should itself be
triggerable emits a semantic marker event in its replacement list (spec §6).

## 3. Cost patterns

The decision rule for all of them: **front-load decisions the caster knows at
announcement** — they ride the cast/activate payload, persist on the stack
object, and are read back at resolution (`chosenOptions`,
`chosenOptionTargets`).

| Pattern | Mechanism | Reference client |
| --- | --- | --- |
| Auto mana payment | `planManaPayment` (mtg/utils.ts) — CR 601.2g-h: pools first, then untapped sources, most-constrained producer per pip; the plan SIMULATES the pool through its taps (a multi-mana source's excess pays later requirements); generic spends colorless first (`spendGeneric`, mirrored in `payMana`); guard accepts if a plan exists, execute emits its taps | any MTG cast; Sol Ring/monoliths ('CC'/'CCC' producers); {T}-ability excludes its own source |
| Manual mana payment (poolsOnly) | `CAST_SPELL` payload `poolsOnly: true` → `planManaPayment({poolsOnly})` skips source collection entirely: the plan may spend FLOATING POOLS ONLY, so the guard's verdict doubles as the client's "CAST armed?" signal and the engine never auto-taps for a manual-pay cast (batch 6 C — the debug client's smart-cast-off / full-control flow stamps it; guard message names the fix) | client manual pay (e2e/mtg-manual-pay.mjs); premium client's full-control cast |
| Self cost reduction | `MtgCardDef.reduceCost(state, card, casterId)` | Witchstalker Frenzy (dynamic count), Spell Stutter (conditional) |
| External cost modification | modifier behavior's `reduceCost` hook, folded over `kind:'modifier'` effects | Haughty Djinn |
| Optional additive costs / modes | `optionalCosts` `{min?, max?, options: {key: {cost, name, targets?}}}`; modes double as Spree/kicker; per-mode targets ride both flat `targets` (fizzle rule, CR 608.2b) and `optionTargets` | Burst Lightning (kicker), Phantom Interference / Three Steps Ahead (Spree) |
| Repeated modal ("choose N, you may choose the same mode more than once") | SEPARATE `modal` `{count, options: {key: {name, targeted?}}}` field + `validateModal` — NOT `optionalCosts` (which dedups keys and attaches per-mode cost). Payload is index-parallel: `modes: string[]` (length `count`, repeats allowed) + `modeTargets: (string|null)[]`; targeted selections' ids ALSO appear in flat `targets` (protection/ward/fizzle see them). Persisted at cast as `modes`/`modeTargets` counters, read back via `chosenModes`/`chosenModeTargets`. resolveSpell AGGREGATES siblings that would collide under the simultaneity law: draws → one counted `DRAW_CARD`, damage → per-victim sum. Enumerator does NOT offer modeless shapes (they fail the guard and `availableActions` drops them). NOT-YET: multi-target all-or-nothing fizzle (CR 608.2b/c) still deferred | Mystic Confluence, Fiery Confluence |
| Non-mana resource payment with substitution | payload carries the chosen payment plan → guard validates it in full → execute emits payment actions *before* the effect | **GA Floating Memory**: `validateMemoryPayment` + `MATERIALIZE` in `grand-archive/materialize.ts` (graveyard cards substitute for random memory banishes) — the model for delve/flashback-style graveyard payments |

| Casting methods (alternative costs) | `alternateCosts` map on defs (declarative, `available` enforcement hook per method) + `payload.method`; ONE authority `computeCastCost` (guard ≡ execute ≡ client price preview) resolves method + options + X/phyrexian + reductions into a `CastCostQuote`; method persisted on the stack object (`chosenMethod`) for "countered this way" riders | Force of Will/Negation/Vigor (pitch), Daze/Gush (return Islands), Fireblast (sacrifice), Snuff Out (life, conditional) |
| Payment-kind registry | `MTG_PAYMENT_KINDS` (mtg/utils.ts): one `{validate, pay}` entry per `MtgCostComponents` key (life, exileFromHand, sacrifice, returnToHand); choices ride `payload.payment`; guard validates the WHOLE plan before anything is paid; executes pay components FIRST, then mana; sacrificed creatures route through CREATURE_DIED. `sacrifice` honors `other:true` ("Sacrifice ANOTHER ~") — the ACTIVATE boundary injects the ability's `sourceId` (same mechanism as `removeSourceCounter`) so the source can't pay for itself | the pitch suite; Zuran Orb (`costComponents`); Legion Extruder (`sacrifice:{type:'artifact',other:true}`) |
| Phyrexian pips | lowercase mana notation ('1bb'); `payload.payment.phyrexianLife` chooses how many pips become 2-life payments; resolved by `resolveManaCost` — works in CAST costs (computeCastCost) AND in ACTIVATED-ability costs (ACTIVATE_ABILITY guard+execute thread the same field; life charged at activation; inert unless a pip is present) | Dismember, Gitaxian Probe (cast); Etali {9}{G/P} transform (ability) |
| Sacrifice-cost mana abilities | `manaAbilities` flags: `sacrificeSource`, `noTap`, `discardHand`, `instantSpeedOnly` (LED's "only as an instant" = dead during any pending-choice freeze); NEVER auto-planned by planManaPayment — activate explicitly, cast off the float | Lotus Petal, Black Lotus, Lion's Eye Diamond |
| Charge-for-mana / any-color | "any color" = the Birds-of-Paradise 5-key `manaAbilities` shape (`w`/`u`/`b`/`r`/`g`, one per color; the activator picks via `payload.abilityKey`). A stored-counter cost rides the `removeCounter: {counterKey, count}` mana-ability flag (`noTap` — removing the counter, not tapping, is the cost); paid at activation by ACTIVATE_MANA_ABILITY, excluded from auto-planning (spends a hidden resource, like sacrifice/life) | Birds of Paradise (any color); Pentad Prism (`removeCounter` charge) |
| Color-gated mana (metalcraft / imprint) | the same 5-key shape, each key `availableIf`-gated so only the currently-legal colors produce — metalcraft counts artifacts; **imprint** stamps the exiled card's colors onto an `imprintedColors` string counter (ETB "may exile a nonartifact nonland card" choice, `cardColors(behavior).join('')`) and each key checks `imprintedColors.includes(<C>)`. Empty gate → a rock that taps for nothing (Mox Opal off metalcraft, Chrome Mox with no imprint) | Mox Opal (metalcraft), Chrome Mox (imprint) |
| Mana-production bonus | "whenever you tap a `<subtype>`/creature for mana, add `<add>`" = the `manaProductionBonus: {whenSubtype?, whenCreature?, add}` def field. ACTIVATE_MANA_ABILITY scans the tapper's controlled permanents after the base mana and appends each matching granter's bonus into the SAME pool — static, no trigger/stack; absent from golden decks so no golden shift | Nissa Who Shakes the World (Forests +{G}), Badgermole Cub (creatures +{G}) |
| Dynamic-amount / chooseable-split mana ability | `producesDynamic(state, controllerId, payload?)` — the payload-aware form; a chooseable split reads `payload.uCount`-style fields off the activation (undefined at plan time). Pair with `oncePerTurn` (ACTIVATE_MANA_ABILITY gates on + stamps `activations_<key>`, cleanup-swept) and your-turn-only via `availableIf`; both are excluded from auto-planning (per-turn resources, like exhaust) so the player activates manually | Vivi Ornitier ({0}: X = power mana split across {U}/{R}, once/turn) |
| Sunburst | reuse the Converge `tracksColorsSpent` machinery: CAST_SPELL stamps `colorsSpent` (distinct WUBRG among all mana spent, generic-paid-with-color included) on the resolving instance; a per-card `resolveSpell` (overriding the artifact cardType's plain `enterBattlefield`) places that many charge counters on entry | Pentad Prism |
| Entry replacement that can PREVENT entry | a choice can't ride the synchronous `replaceAction` chokepoint, so "if it would enter, you may … instead" lives in a per-card `resolveSpell` that posts the choice INSTEAD of moving the permanent — it lingers on the stack under the choice-freeze (no double-resolution: the freeze halts stack resolution) until the answer moves it to battlefield (kept — never touches graveyard) or graveyard (declined). Skip the choice when the alternative cost is unpayable (no land → straight to graveyard) | Mox Diamond |
| Cycling | `cycling: {cost}` def data + CYCLE_CARD action: discard is the COST (routed through DISCARD_CARD so discard triggers fire), the draw is a respondable `cycling_draw` ability on the stack | Miscalculation |

Other Wave-1 utilities: `targetStackSpell(opts)` (the counterspell-suite
target factory), `destroyPermanent` (creatures/planeswalkers die through
CREATURE_DIED — replacements apply), `gainLife` (THE life-gain path — consults
`cant_gain_life`; never write health up directly), `cardColors` (explicit
`colors` def data, else derived from mana-cost pips).

### Keywords (MTG)

Printed keywords are def booleans read through `hasKeyword` (grants come from
modifier `grantKeywords`): flying, haste, trample, hexproof, firstStrike,
doubleStrike, **deathtouch** (marks `deathtouched` on victims in
`applyMtgDamage`; the death SBA treats any marked damage as lethal; division
math via `lethalRemaining(state, blocker, attacker)`), **lifelink**
(simultaneous `gainLife` in `applyMtgDamage`, NOT a trigger), **vigilance**
(DECLARE_ATTACKERS skips the tap), **reach**, **menace** (declaration-shape
check), **defender**, **indestructible** (`destroyPermanent` no-ops; the
lethal-damage SBA skips; 0 toughness still dies, CR 704.5f), **shroud**
(`targetingRestrictionError`, blocks everyone). A creature's {T} mana ability
respects summoning sickness (ACTIVATE_MANA_ABILITY guard, CR 302.6).

### ETB triggers & the entry event (MTG)

`enterBattlefield` emits a semantic `PERMANENT_ENTERED` event after the move;
ETB triggers key on it and check `payload.entityId === self.id` (Baleful
Strix). ETB triggers WITH targets/choices go through the trigger → pending
choice → stack-ability chain (Screaming Nemesis pattern; Solitude, Orcish
Bowmasters). **Evoke** = an `alternateCosts` pitch method + a
`PERMANENT_ENTERED` trigger that reads `chosenMethod(self)` and mints a
respondable sacrifice ability (Solitude).

### Mandatory additional costs (MTG)

`additionalCost` def data (applies whatever the method; `life: 'X'` scales by
`payload.x` — Toxic Deluge) vs `requiresMethod` (the printed cost alone is
uncastable; methods carry the "discard a card OR pay 3 life" choice — Bitter
Triumph). First `Effect.counters` client: Toxic Deluge registers one
magnitude-carrying modifier per creature from a single seq read.

### The tutor pattern (MTG, Wave 3)

Library searches are pending choices over a hidden zone (mid-resolution by
nature — the searcher learns the contents at resolution):

- **Per-card inline choices**; behavior key-addressed via the choice template
  id — deliberately NO stringly-typed filter registry (user decision,
  2026-07-04). Structurally identical searches share ONE parameterized
  template: `fetch_land_search` serves all 12 fetchlands, its single
  `validateAnswer` reading typed params (`subtypes` JSON / `basicOnly`) from
  the instance counters.
- **Decline arm** `{cardId: null}`: always legal on a quality-restricted
  search (CR 701.19 fail-to-find ≡ the totality law); legal only on an empty
  library otherwise (`validateSearchAnswer`).
- **Visibility (DECISION-INFORMATION — two layers)**. The GENERIC INVARIANT
  (cross-game, at the seat fuzzer's VISIBILITY level): any entity id a pending
  choice DOES name in its params must RESOLVE in the chooser's own redacted view —
  resolvability, NOT face visibility (a face-down/blanked shell that resolves as an
  object passes, so "target a face-down creature" stays legal). It keys off the
  generic `…Id`/`…Ids` convention only, so it never fires for a DSL that names no
  ids (a bluffing game where hidden decision-info is a mechanic is NOT forced to
  comply). A template that legitimately names ids the chooser can't see DECLARES an
  opt-out — `blindIds: '<justification>'` on its def — and the guard then skips it
  as a KNOWN, REPORTED exception (`seat-playability.fuzz.test.ts` lists every
  declared `blindIds` with its reason; none exist today). — The MTG CONVENTION
  (strong form) is what makes the invariant bite for us: a choice ABOUT hidden-zone
  cards REVEALS them to the chooser for the choice's duration — `revealEntity(…
  toPlayers:[chooser])` in the SAME batch as the `postChoice`, concealed again in
  `resolveChoice` — AND names the card in its params with an `…Id` key (surveil's
  `{cardId}`) so there is something to resolve. References: `surveilLand`/`Opt`
  (own library top), `duress` (target opponent's hand), `postLibrarySearch` (whole
  library). Skipping the reveal is the "surveiled card invisible" class — the named
  id is an id-less stub in the chooser's view → the guard turns red (proven by
  removing surveilLand's reveal). The convention is PARAMS-first because
  `genericChoiceAnswers` (index.ts) sprays hidden ids across domain ANSWER keys
  (`card`/`target`/`top`…) as declined over-proposals, so an answer-key check would
  false-positive; the strict-`…Id` OFFER check still covers real enumerated-answer
  ids (search's `{cardId}`). `postLibrarySearch` reveals the whole library to the
  SEARCHER while the choice pends; `searchResolutionActions` conceals everything
  seen (except a kept-on-top card), seeded-shuffles, and delivers (hand /
  battlefield via `enterBattlefield` / graveyard / deckTop-after-shuffle;
  `revealToAll` for "reveal it" tutors is retracted after delivery).
- Scry/surveil/top-N ride the same choice machinery: `scryActions` +
  `scryChoiceDef(n, {thenDraw})` (Preordain), Brainstorm/Ponder/Sensei's Top
  reorder via `moveEntity index: 0` (deck top is index 0). `manaValue` derives
  CMC from the cost notation.
- **Surveil** has two shared posted-choice templates split by arity: `surveil`
  (surveil 1, N=1 — a boolean `{toGraveyard}` bin-or-keep, no ordering; clients: the
  ten surveil lands + Consider) and `surveil_bin` (surveil 2+, N>=2 — a `{bin, top}`
  partition that also reorders the kept cards; clients: Master of Death, Twilight
  Diviner, Dragon's Rage Channeler at N=1, Kaito). When a card adds a "then draw"
  rider (Consider, Kaito's 0) the draw MUST run after the surveil resolves (it
  reads the post-surveil top), and the shared templates carry no rider — so the
  card keeps a thin lifted `surveil` choice that **delegates** to the template's
  exported `validateAnswer`/`resolveChoice` and appends the draw, rather than
  re-copying the partition logic.
- **Chained choices for ordering** (Barrowgoyf mill→salvage; Palantír
  scry→oracle): when a second decision must read state the FIRST choice
  mutated, don't post both at once — the first choice's `resolveChoice`
  posts the second via `postChoice(state, choiceTemplateId(card, key2),
  chooser2, params, choice.id)` (uniq = the resolving choice's id). Palantír
  scry (controller reorders the deck top) must resolve before the oracle
  choice's mill reads that top; the two choices also flip chooser (controller
  → the target opponent). A "target opponent may" decision in 2-player is the
  opponent-computed `oracle` choice, no formal targeting (the sole opponent).

### Reveal lifecycle — bounding `revealEntity` (MTG, 2026-07 audit)

`state.reveals` (`REVEAL_ENTITY`/`CONCEAL_ENTITY`, `src/engine/actions.ts`) is
a side store of per-viewer visibility EXCEPTIONS, additive and NEVER
auto-swept by a zone move (`MOVE_ENTITY` does not touch it — only
`REMOVE_ENTITY`, when the entity ceases to exist entirely, drops its rows).
This means a `revealEntity` call is a STANDING GRANT until something
concretely retracts it — the DSL, not the engine, owns bounding it. Every
`revealEntity` site needs one of three closures:

1. **`concealEntity` in the continuation** — the reference shape (Opt,
   `surveilLand`, `duress`, `once_upon_a_time`, `docs/patterns.md` §"The
   tutor pattern"). The choice's `resolveChoice` retracts the reveal after
   consuming it.
2. **The revealed entity MOVES to a public zone** (battlefield, graveyard,
   stack, exile — any field with no `visibility` def, i.e. public by
   default) — the reveals-store row becomes REDUNDANT (the field default
   already shows it to everyone), so omitting the conceal is not a privacy
   leak. It IS still a stale row, though — see below.
3. **A genuinely permanent-by-rule reveal** ("revealed until end of turn",
   an actual public announcement) — rare; the one live case is
   `shelldock_isle`'s hideaway unveil: the hidden card carries its OWN
   `EntityVisibility` face-down override (`[chooserId]`) even though it
   sits in the (public) exile field, so unveiling's `revealEntity(...,
   'all')` is load-bearing — concealing it would make the card invisible
   to opponents again mid-cast-window, which is wrong. It clears only when
   the card leaves exile (cast).

**The 2026-07 hygiene pass (client bug: "phantom context cards" — a stale
`state.reveals` entry resurfacing in a later, unrelated choice dialog)
audited every `revealEntity` site pool-wide and found two failure classes:**

- **Private-zone leaks** (mechanism 1 skipped entirely): a card stays in a
  hidden zone (library top, an un-taken hand card) after its choice
  resolves, with no matching conceal — e.g. `surveil`/`surveil_bin` never
  concealed the KEPT top card, `dig_bin`/`dig_hand_bottom` never concealed
  the bottomed/library-bound cards, `duress`'s shared `pick` choice (and
  its family — Thoughtseize, Inquisition of Kozilek, Grief, Collective
  Brutality, `handJailPickChoice` for Deep-Cavern Bat/Tidehollow Sculler)
  never retracted the whole-hand reveal it granted, `scryChoiceDef` (shared
  by Preordain and friends) never concealed either scry bin, Cascade's
  bottomed exile-miss cards stayed revealed, and a `revealEntity` with NO
  decision window at all (Urza's Bauble's `REVEAL_RANDOM_HAND_CARD`,
  Mishra's Bauble's peek, Gitaxian Probe, a declined Miracle) simply never
  had a conceal to begin with. All fixed: shared templates got the conceal
  added once (fixing every card built on them); one-off cards got it
  inline; a reveal with no natural continuation reveals-and-conceals in
  the SAME action batch (the journal/delta still shows the momentary
  look — `playerDelta`'s replay judges `REVEAL_ENTITY`/`CONCEAL_ENTITY` at
  their own moment, so the peeker's delta keeps the identity even though
  the state converges back to fully hidden).
- **Public-zone leftovers** (mechanism 2, technically bounded but sloppy):
  a card is revealed then moves to a public zone (Chandra's exiled card,
  Fallen Shinobi's heist, The Legend of Roku, Oath of Druids, Doomsday's
  exile pile) without a conceal — harmless for visibility (the field
  default already covers it) but leaves a dead row that outlives its
  purpose. Swept too, for the same reason: a client that renders "revealed
  context" off the presence of a `state.reveals` row (rather than
  cross-checking current zone) can't tell a live grant from a stale one.
  **Convention going forward: conceal the WHOLE revealed set at
  resolution, including ids that ended up in a public zone** — it's a
  no-op for visibility and cheap, and it's what keeps the reveals store an
  accurate "visible right now" answer instead of an append-only log.

No fuzz-campaign invariant was added for this (considered: "no
`state.reveals` row points at an entity in a currently-public zone"). It
isn't cheaply expressible at the seat-fuzzer level: a correct check needs
"effectively public" (field default public AND no per-entity
`EntityVisibility` override), not just field-level publicness, or it
false-positives on `shelldock_isle`'s intentional case above — and there's
no cheap way to confirm no OTHER card in the ~683-pool relies on the same
face-down-in-a-public-field trick without auditing every `SET_ENTITY_VISIBILITY`
site too. Prefer this written convention + code review over a noisy ratchet.

### Lands (MTG, Wave 4)

Almost the entire land base is factory-built DEF DATA on earlier machinery:
`dualLand`/`shockland`/`fastland`/`surveilLand`/`vergeLand`/`triome`/
`horizonLand` (mtg/cards/<id>/card.ts). The new def surface: `entersTappedIf`
(conditional self-only entry tap, evaluated pre-entry by the chokepoint);
mana-ability riders `lifeCost`/`selfDamage`/`producesDynamic` (Cradle,
Academy)/`onlyIfControlsSubtype` (verges); ability `activationCondition`
(Library of Alexandria — REMEMBER: new ability def fields must be copied by
liftInlineAbilities); `channel` (hand-activated, CHANNEL_CARD, lifted like an
inline ability). Shared entry choices: `shockland_entry`, `surveil`.
Plan rule extended: mana abilities that spend hidden resources (sacrifice,
life, self-damage) are NEVER auto-planned — activate explicitly, cast off the
float.

- **Activated-ability authoring convention (load-bearing for ability GRAFTING —
  Agatha's Soul Cauldron):** every activated ability of a permanent MUST be
  authored as either (a) an inline `abilities: { key: {...} }` entry — lifted to
  a `types:['ability']` template by `liftInlineAbilities` (uniform, no per-card
  opt-out) and resolved via `abilityTemplateId(<ownerCardId>, key)` — or (b) a
  `manaAbilities: { key: {...} }` entry (the no-stack mana fast path, resolved by
  `manaOptionsFor`/`ACTIVATE_MANA_ABILITY`, deliberately NOT lifted). NEVER
  hand-roll an activated ability inside an action executor: an unlifted ability
  is neither uniformly resolvable NOR graftable. These two schemas together are
  exactly what "all activated abilities" spans — an effect that borrows another
  card's activated abilities (Agatha grants a counters-bearing creature the
  activated abilities of creature cards exiled with it) resolves the borrowed
  ability against the DONOR card's template (`abilityTemplateId(donorId, key)`
  for `abilities`; the donor's `manaAbilities` map for mana) with the RECIPIENT
  as source. New ability def fields must be copied in `liftInlineAbilities` or
  they silently vanish from the lifted template (the Library-of-Alexandria
  REMEMBER above). Special actions (CHANNEL_MANA, TURN_FACE_UP, FORETELL) are CR
  116.2 special actions, NOT activated abilities — correctly excluded from both
  schemas and from grafting.

### Cast-from-elsewhere (MTG, Wave 5 — beachhead B6)

`locateCastableCard` (mtg/actions.ts) is the single zone-legality authority:
hand; exile via impulse permissions OR granted-cast stamps; graveyard via
printed `graveyardCasting` (flashback → destination exile / escape → normal),
a granted stamp, blanket Breach escape (`grantsGraveyardEscape` def flag on a
controlled permanent, method 'breach' = own cost + exile three), or a
player-anchored `kind:'permission'` row (Yawgmoth's Will — also unlocks
PLAY_LAND from the yard). Key pieces:

- **Enumeration must MIRROR the guard** (the CAST_SPELL enumerator only OFFERS
  hand + impulse-exile by default; a guard that accepts a zone the enumerator
  never scans = a cast reachable by direct dispatch but invisible to every
  client, because `availableActions` = enumerate ∩ guard). `graveyardCastMethods`
  (mtg/actions.ts) is the enumeration mirror of `locateCastableCard`'s graveyard
  ladder — for each yard card it returns every `{method, payment?}` the ladder
  currently accepts, reading the SAME predicates (`availableParagon`,
  `graveyardCastPermission`, `isPermanent`, `manaValue`, `grantedCastActive`) so
  the two can't drift; `enumGraveyardCastShapes` stamps that method + a
  representative non-mana payment onto the base/target/option/X crossing (never a
  method-less base — except the blanket-permission `method:undefined` shape that
  hits the guard's `default` arm). Parity holds because the guard re-filters
  unpayable-mana offers. Breach (exile three) and retrace (discard a land) are
  enumerated too: `graveyardCastMethods` reconstructs the same cost component
  `computeCastCost` synthesizes and prices it through `representativePayment`
  (extended to handle `discard`); their eligibility predicates mirror
  `locateCastableCard` (`grantsGraveyardEscape` permanent + nonland for breach;
  the `retrace` permission row for instants/sorceries, or a
  `grantsRetracePermanents` permanent for nonland permanents on your turn).
  `PLAY_LAND` already scanned the yard, so this closed the SPELL half of the
  same rule. Client surfacing of these off-hand offers is the browser-pick path
  (`card-game-client` `openZoneBrowser`/`hasPlayOffer`), the play analogue of the
  Agatha off-board target picker — both derive from `availableActions`, no
  per-card wiring.
- **Granted-cast stamps** = instance counters (`grantedCastCost/Method/
  Destination/Turn` — the impulse pattern generalized): Snapcaster's
  flashback grant, the madness window, Dauthi's free play. Turn-stamped,
  self-expiring; cross-partition exile lookup honors `impulsePlayableBy`.
- **Player-anchored effect rows** via `alwaysLiveAnchors` (shared
  EffectLifecycleOptions): rows whose targetId is a player id survive the
  liveness sweep and expire by `Effect.counters.untilEndOfTurn` (the cleanup
  phase's generic disembodied-effect expiry). Also the future home of real
  emblems.
- **Destination overrides**: `counters.stackDestination` persisted at cast;
  ALL stack exits (resolution terminal, fizzle, SPELL_COUNTERED) honor it —
  flashback exiles however it leaves.
- **Madness** = def-data replacement (B4): the DSL's replaceAction consults
  `madness` on the discarded card AFTER the registry declines, rewriting the
  discard into exile + the shared `madness_window` choice; a live window
  bypasses timing (CR 702.35a).
- **Zone-change replacements**: `gy_to_exile` (Will) and `dauthi_void`
  (registered on entry via def `replacements: string[]`) intercept
  MOVE_ENTITY-to-graveyard — which covers EVERY graveyard-bound path, since
  discards/deaths/counters/terminals all execute a move.
- **Delve** = `delve: true` def flag + `payment.exileFromGraveyard` (each id
  pays {1} of generic); **escape** = alternateCosts with the
  `exileFromGraveyard` payment kind + `chosenMethod` read by
  sacrifice-unless-escaped triggers.
- **+1/+1 counter-placement replacement** (Michelangelo's "that many plus
  one") = a source-anchored MTG_REPLACEMENTS entry (`mutant_might`, def
  `replacements`) rewriting a `plus1` ADD onto a creature the source's
  controller controls: value → value+1, marked `mutantBumped` to break the loop
  (the quantum_draw shape). Michelangelo is Legendary (one per player), so at
  most one applicable source per event and the single marker is exact; a
  general doubler with N stacking sources would need a per-source marker.
- **Stun counters** (Baloth Prime) = a general untap REPLACEMENT in
  replaceAction: a MODIFY_ENTITY_COUNTER setting `tapped`→false on a permanent
  with `stun > 0` is rewritten to remove one stun counter (it stays tapped).
  Because both the untap step and every untap effect set `tapped`→false, one
  interception covers them all. "Enters tapped with N stun counters" rides the
  NEW `entersWithCounters` def flag (fixed entry counters, the static analogue
  of tokens' `enterCounters`, applied by enterBattlefield after `entersTapped`).
- **Level up** (Hexdrinker) = a `sorceryOnly: true` {1} activated ability that
  adds a `level` counter; a `level`-driven `layer:'7b'` modifier sets P/T by
  band. Band-specific keywords/protection are registered as permission rows at
  the crossing (in the ability's resolveEffect: `if (next === 3) …; if (next
  === 8) …`) — additive since a later band supersedes (protection-everything ⊃
  protection-from-instants, so the earlier row is left as harmless redundancy).
  Protection tiers reuse the engine's rows: `protection_from_type` (NEW —
  keyed on `counters.cardType`, checked on the CAST_SPELL targeting path which
  now passes the spell's `behavior.types`) and `protection_everything` (The One
  Ring's targeting+damage prevention, now honored for PERMANENTS not just the
  sheltered player).
- **Monstrosity / becomes-monstrous** (Alpha Deathclaw): a `monstrous` boolean
  latch counter + N +1/+1 counters, the ability `activationCondition`-gated on
  `!monstrous` and re-checked at resolution so it fires once. "When ~ enters OR
  becomes monstrous, <effect>" shares ONE targetsPending-ability+choice (the
  Woodfall Primus shape) between the ETB trigger and the monstrosity ability's
  own resolveEffect — each mint disambiguated by a distinct `uniq` (the trigger
  passes its firing index; the resolution passes its own instance id).
- **Numeric keyword counters** (Arwen): `hasKeyword` folds a `<keyword>Counter`
  instance counter that is EITHER a boolean flag (Metamorphosis Fanatic's
  `lifelinkCounter: true`) OR a positive count (CR 122.1 — counters are
  countable). The count form lets the `removeSourceCounter` cost component spend
  one (Arwen's "{1}, Remove an indestructible counter"). Arwen enters with the
  counter via an ETB trigger; the ability grants indestructible-EOT (a
  registered `untilEndOfTurn` modifier) + +1/+1 and lifelink counters to another
  creature and to herself.
- **Graveyard-resident static** (Anger's "as long as this card is in your
  graveyard … creatures you control have haste") = `graveyardStatic: string[]`
  def field, the graveyard analogue of `staticAbilities`. onStateSettled
  add-if-missing (keyed on source+key so a re-milled card never doubles)
  registers each key as an `aura: true, inherited: true` modifier anchored to
  the graveyard card. The liveness sweep's `inheritedFields` keeps an
  `inherited` modifier alive while its anchor sits in the graveyard/exile (the
  same flag inherited TRIGGERS use — Vengevine); the modifier's `matchTarget`
  gates the full live condition (graveyard residency + any other clause) and
  MUST read PRINTED types/subtypes (`getCardBehavior(...).subtypes`), never a
  fold like currentSubtypes/isCreatureNow — a fold re-enters applicableModifiers
  → the matcher → infinite recursion (the Krang rule). Covers every
  graveyard-arrival path (death, mill, discard) uniformly because registration
  is settle-time on zone RESIDENCY, not on an entry event.
- **Symmetric each-upkeep trigger** (Oath of Druids): an UPKEEP_BEGAN trigger
  that reads `payload.playerId` and benefits THAT player (no `=== controller`
  filter — it fires on every player's upkeep and acts for the upkeep player,
  not the enchantment's controller). The condition ("an opponent controls more
  creatures") is checked in the handle; the effect is a boolean choice posted to
  the upkeep player whose yes-arm runs Black Widow's reveal-until-a-creature scan
  (`enterBattlefield` the first creature, bin the earlier reveals).
- **Retrace** (Wrenn's emblem; Six) = method `'retrace'` in computeCastCost
  (own mana cost + a `discard` land component). Two grant shapes in
  locateCastableCard's retrace branch: Wrenn's emblem = a persistent
  `kind:'permission' key:'retrace'` row (instants/sorceries, always); **Six** =
  a `grantsRetracePermanents` def flag on a battlefield permanent (nonland
  permanent cards, gated `pid === activePlayerId` — during your turn only),
  the same conditional-battlefield-grant shape as `breach`/`grantsGraveyardEscape`.
- **Escalate** (Collective Brutality) = `escalate: MtgCostComponents` def field:
  the escalate cost paid ONCE PER MODE beyond the first (modes = the card's
  `optionalCosts.options`). `computeCastCost` multiplies it by (chosenModes − 1)
  — mana escalate adds to the mana string, `discard`/`life` push one scaled cost
  component (`{ discard: { count: 1 } }` → a `discard` component of count
  modes−1, paid via `payment.discard`). Modes are the Kolaghan's Command
  modal-via-`optionalCosts` shape (min/max + per-option `targets`); the discard
  cost component + DISCARD_CARD payment kind already existed (retrace/Bitter
  Triumph).
- **Mayhem** (Carnage, Crimson Chaos) = `graveyardCasting: { method: 'mayhem' }`
  (NO exile destination — the card is cast directly from the graveyard, unlike
  madness's exile) + an `alternateCosts.mayhem` gated on a NEW general
  `discardedOnTurn` stamp. That stamp is written at the graveyard-ARRIVAL
  chokepoint whenever the pre-move zone was the hand (a hand→graveyard move IS
  a discard, CR 701.8a), so any card can gate "if you discarded it this turn".
  Reference: Carnage's `available` predicate = in graveyard AND
  `discardedOnTurn === turnNumber`.
- **Granting a triggered ability to ANOTHER creature** (Carnage's reanimated
  target gains "when it deals combat damage to a player, sacrifice it"): declare
  the ability as a `dynamicOnly` trigger on the GRANTING card's `triggers` map,
  then `addTrigger({ trigger: { instanceId, sourceInstanceId: <target id>,
  sourceTemplateId: <granting card>, triggerKey, order } })` at resolution — the
  def is looked up on the granting template but `self` binds to the target, so
  the handler's `self.id` is the reanimated creature. Same shape as
  `shallowGraveActions`' `exile_doom` and Flickerwisp's `return_home`. A
  characteristic grant that is a keyword (Carnage's "attacks each combat if
  able") rides a `<keyword>Counter` instead — `mustAttackCounter: true`, which
  `hasKeyword` folds into the baseline (persists on the object, not until EOT).

### The layer pipeline (MTG, Wave 6a)

`applicableModifiers` (mtg/utils.ts) is the CR 613 fold spine, scoped to the
pool: modifier behaviors declare `layer: '7a' | '7b' | '7c'` (default 7c) for
the P/T hooks; `modifyTypes`/`modifySubtypes` hooks are inherently layer 4;
grantKeywords is layer 6; +1/+1 counters apply last (7d). Rules read LIVE
characteristics on the battlefield: `currentTypes` / `currentSubtypes` /
`isCreatureNow` (combat guards, death SBA, targeting, verge conditions);
off-battlefield objects keep printed values. `manaOptionsFor` is the single
mana-ability authority (def abilities + CR 305.6 INTRINSICS of live basic
land types — an Urborg-swamped land taps for {B}); every permanent now
enters summoning-sick (inert until live types say creature — CR 302.6,
same-turn animation can't attack or {T}). WARNING: a layer-4 matcher must
read PRINTED types, or it recurses into its own fold. Delayed one-shot
triggers: declare `dynamicOnly` (never auto-registered at entry; an effect
addTriggers it onto its own anchor — Sneak Attack's doom) and `inherited`
(lives/fires from exile/graveyard — Flickerwisp's return); one-shots consume
their own row in the handle.

### Clones & control change (MTG, Wave 6b)

- **Clones** (`becomeCopyOf`, mtg/utils.ts): the shell instance is REPLACED
  wholesale — same id/owner, the copied card's TEMPLATE id (behavior follows
  entityId), target's own printed overrides carried — then re-enters through
  the chokepoint so the copied card's abilities register and its ETB
  triggers fire. The shell's own effect rows are consumed first (or its
  copy-choice trigger re-fires on the re-entry event). Copy exceptions
  (Image's Illusion + sac-when-targeted, Metamorph's artifact-in-addition)
  ride as dynamic modifier/trigger rows keyed to the CLONE's template. The
  optional `opts` (keepName/power/toughness/addSubtypes) forces name + printed
  P/T and UNIONS extra subtypes — Superior Spider-Man ("a 4/4 Spider Human Hero
  in addition to his other types", copying a creature card in a GRAVEYARD then
  exiling it; the copy exception rides the shell-strip so Mind Swap doesn't
  re-fire on the copy's entry).
- **Control change** (`gainControl`): control IS the battlefield partition,
  so theft is a move + fresh summoning sickness (CR 302.6); `owner` on the
  instance keeps bounces/deaths routing home. Oko −5 = two gainControls.
- **"Loses all abilities"** (Oko's elk): de-register every row the permanent
  sourced + an `abilitiesLost` instance flag gating printed keywords
  (hasKeyword), activated abilities (ACTIVATE_ABILITY guard) and mana
  (manaOptionsFor → {}); later GRANTS still apply. Cleared on re-entry
  (new-object rule). The elk form is one modifier: type-SET + subtype-SET +
  7b base 3/3.
- Emblems remain battlefield pseudo-entities (Dack's, Jaya precedent) —
  candidates for player-anchored rows via alwaysLiveAnchors later.

### Equipment & vehicles (MTG, Wave 7)

- **Equipment** (`equipmentDef` factory): artifact + Equipment subtype, a
  sorcery-speed equip ability repointing `attachedTo`, aura-style boost
  modifiers selecting the host via matchTarget. TRAP: matchTarget receives a
  SYNTHETIC source ({id, entityId} — no counters); read the LIVE instance
  via findEntity before touching `counters.attachedTo`. The host-left SBA
  UNATTACHES equipment (auras still die). Living weapon = entry trigger
  minting a Germ and attaching. Equipped-creature triggers live on the
  equipment and compare against its own attachedTo (Skullclamp's dies-draw,
  Kaldra/Jitte's combat-damage listeners via the `combat` flag).
  **Job select** (Astrologian's Planisphere) is living-weapon minting a
  non-Germ token (a 1/1 Hero) — same entry-trigger shape, different token
  template. Its granted keyword-clause reuses those attachedTo-gated
  equipment triggers (a `SPELL_CAST` noncreature listener + a `CARD_DRAWN`
  `ordinal===3` listener, each adding a `plus1` to attachedTo — Faerie
  Mastermind's Nth-draw shape); the granted TYPE ("is a Wizard in addition")
  is an aura `modifySubtypes` modifier passed through `equipmentDef`'s
  `modifiers` (auto-registered via `staticAbilities = Object.keys(boost)`),
  gated by the same attachedTo matchTarget as the boost.
- **Reanimation auras** (zone-crossing attachment — Animate Dead, Necromancy):
  an Aura that enters attached to a creature card in a GRAVEYARD and drags it
  onto the battlefield. Shared back-end `reanimateAndAttach(state, auraId,
  controllerId, targetId)` (mtg/utils.ts) runs in `resolveEffect` — BEFORE the
  enchantment's own `enterBattlefield` terminal — so it (a) `enterBattlefield`s
  the graveyard creature under your control (the Reanimate/Recurring-Nightmare
  precedent) and (b) sets the Aura's `attachedTo`+`attachedSeq`; the Aura then
  enters with its host already named, so its `aura:true` modifier (Animate
  Dead's −1/−0, the Monster Role shape) binds on entry. Target validated by the
  shared `targetCreatureCardInGraveyard()` factory. "When this Aura LEAVES the
  battlefield, that creature's controller sacrifices it" = the def-data flag
  `sacrificeHostOnLeave`, consulted at the LEFT_BATTLEFIELD chokepoint (the
  shuffleBackToLibrary pattern): the host is sacrificed ONLY if still on the
  battlefield, so a host that died first (dragging the Aura off via the 704.5m
  SBA) is not double-sacrificed. Necromancy adds flash (`validateCast: () =>
  true`) and the instant-speed downside: CAST_SPELL stamps `castAtInstantSpeed`
  when `sacIfInstantSpeed` and sorcery timing was illegal at cast; resolveEffect
  then arms a `dynamicOnly` `necro_doom` trigger that self-sacrifices at the
  next END_STEP_BEGAN (≈ the printed cleanup — no in-pool card distinguishes
  them), which cascades into the host sacrifice via sacrificeHostOnLeave.
- **Vehicles**: crew = the `tapCreatures` payment kind (own untapped
  creatures totalling N power; a Pilot's `crewBonus` counts) on a crew
  ability whose effect registers an until-EOT layer-4 creature-type modifier
  — the creature-land animation shape.
- **`tapPermanents` cost kind** (Otharri's "Tap an untapped Rebel you
  control"): tap N distinct untapped permanents you control matching an
  optional subtype — distinct from `tapCreatures` (crew, which taps for a
  power TOTAL). `costComponents: { tapPermanents: { subtype: 'Rebel',
  count: 1 } }`; validate rejects tapped / wrong-subtype / duplicate ids,
  pay taps them.
- **Experience counters** (Otharri): a per-player PERSISTENT counter (no
  phase reset), wired exactly like `energy` in 5 sites (index.ts counters
  array, types.ts MtgCounters, mtg/tests/harness.ts + engine.test.ts×2 makeState
  literals). Otharri's attack trigger reads the POST-increment total to
  mint that many tokens ("for each experience counter you have" AFTER the
  +1 — computed once against the trigger's snapshot).
- **Self-recursion from graveyard** (Otharri's rekindle): the
  `activateFromGraveyard` ability seam (shared with Unearth/eternalize) —
  resolveEffect reads `instance.counters.source` (the graveyard card id),
  `enterBattlefield`s it, then taps it. No new mechanism; the recursion is
  the ability's effect, the untapped-Rebel tap is its `tapPermanents` cost.
- New payment kinds: `removeSourceCounter` (Jitte's charges; ACTIVATE
  injects the sourceId), `tapCreatures`, `tapPermanents`, sacrifice `nontoken` filter
  (Thopter Foundry). `spells_cast_this_turn` per-player counter (Cori-Steel
  flurry reads the exact ordinal at fire time — casts are serial). Buyback =
  optionalCosts entry + a resolveSpell override sending the bought-back copy
  to hand (Corpse Dance).

### Multi-face cards (MTG, Wave 8)

Faces are SEPARATE templates linked by machinery — never a second def inside
one card:

- **transformTo**: same OBJECT (counters persist, no entry event, CR 712.8) —
  swap entityId via remove+place, de-register old rows, register the new
  face's, emit semantic TRANSFORMED (Revealing Eye's trigger).
  **exileAndReturnTransformed**: a NEW object — full chokepoint re-entry, so
  a flipped-in Jace gets loyalty and a flipped-in Kiki is summoning-sick
  (both are the real rules).
- **Adventures**: an alternateCosts method named 'adventure' + hooks branch
  on `self.method`/`chosenMethod`; the adventure resolution exiles with an
  `adventurePlayableBy` stamp (any later turn, printed cost, default method).
- **MDFC land backs**: def `backFace` + PLAY_LAND `payload.face: 'back'` —
  transform in hand, then normal land entry (the pay-3 entry choice reuses
  the parameterized shockland_entry).
- **Sagas**: `sagaTriggers` factory — lore 1 + chapter I on entry, +1 per
  MAIN1_BEGAN (new semantic event), sacrifice or transform after the final
  chapter. Urza's Saga gates its granted abilities on lore (`availableIf` on
  mana abilities, activationCondition on the Construct).
- **Split/overload**: methods again — Life // Death is requiresMethod with
  two mode methods; Damn's overload swaps targeted destruction for
  everything (absent `targets` now defaults to [] — the method-aware
  validator owns the decision).
- ACTIVATE {T} sickness is CREATURE-gated via live types (CR 302.6) — an
  artifact or Urza's Saga taps the turn it arrives; a flipped-in Kiki waits.

### Planeswalkers & rule-changing statics (MTG, Wave 9)

- **Loyalty machinery** (predates the cube, extended here): `loyaltyCost` on
  an ability = sorcery-speed + the shared once-per-turn `activations_loyalty`
  latch + up-front loyalty payment (CR 606.5, paid at activation — countering
  doesn't refund). Def `loyaltyAtInstantSpeed` (The Wandering Emperor) lifts
  the timing gate while the walker is summoning-sick (a documented proxy for
  "entered this turn").
- **Cast prohibitions are a def hook, not rows**: `prohibitCast(state,
  casterId, card) => string | null` on any permanent def; the CAST_SPELL
  guard scans the battlefield via `castProhibitionError` (skips
  `abilitiesLost` sources). Teferi Time Raveler and Jennifer Walters are
  pure def-data — no registration, no expiry, nothing to sweep. Use rows
  only when a prohibition OUTLIVES its source.
- **Permissions that widen timing are player-anchored rows**: kind
  `'permission'`, key `'sorceries_flash'` (Teferi +1, expiresAfterTurn) or
  `'retrace'` (Wrenn emblem, NO expiry — a permanent emblem is just a row
  that never dies; `alwaysLiveAnchors: state.players` keeps the sweep off
  it). The CAST_SPELL guard and `locateCastableCard` consult them; 'retrace'
  is a builtin `computeCastCost` method (own mana + `discard {count:1,
  type:'land'}`).
- **Draw interception**: `draw_limit` (Narset/Leovold — surplus opponent
  draw becomes nothing) and `hullbreach` (surplus draw becomes the
  controller's Treasure) live in MTG_REPLACEMENTS keyed off
  `cards_drawn_this_turn` read PRE-draw. A "draw N" chain replaces one link
  per interception — a replacement that consumes a chained DRAW_CARD must
  RE-EMIT the `count-1` continuation or it silently swallows the rest
  (hullbreach does; draw_limit deliberately drops it — every later draw is
  equally prohibited).
- **Causer-provenance protection** ("spells/abilities your opponents control
  can't cause you to discard/sacrifice" — Tamiyo, Collector of Tales):
  distinguishing an OPPONENT-forced action from a self-chosen one needs a causer
  on the event, because the target player is identical in both. (1) DISCARD: an
  optional `causedBy` (effect-controller id) on `DISCARD_CARD`, stamped ONLY at
  opponent-forced sites (Duress/Hymn/Mind Twist/coercion, and the symmetric
  wheels/Balance/Liliana +1/Archon/Memory Jar where an opponent's copy hits
  you); EVERY self-discard (loot/rummage/cycling/madness/own cost) omits it. The
  protection is a source-anchored `no_forced_discard_sac` MTG_REPLACEMENTS row
  (def `replacements`, the Leovold shape — auto-registers on entry, auto-sweeps
  when the source leaves, protected player read LIVE as the source's controller
  so it follows control) that returns `[]` when `causedBy ?? playerId` is an
  opponent of the protected player. Absent `causedBy` ⇒ causer === discarder ⇒
  never blocked. (2) SACRIFICE can't ride the synchronous replaceAction
  chokepoint (a forced sac POSTS A CHOICE), so it's a DSL guard, not a
  replacement: `forceSacrifice(state, victim, {causer,mode,qualifies,uniq})`
  (utils.ts) is THE consolidated edict poster (Sheoldred's Edict, Liliana −2
  route through it) and calls `canForceSacrifice`/`forcedActionShielded` inside;
  bespoke edicts that keep their own choice flow (Liliana −6, Ajani −4, Emrakul
  annihilator, Portal to Phyrexia, Archon, Balance) consult the same guard.
  BOUNDARY: sacrifice-as-your-own-COST (`payment.sacrifice`, "Sacrifice a
  creature: …") is a different path and is NEVER gated. Both halves share the
  one row as the anchor; every gate no-ops without a live row (golden-neutral).
- **Partial-legality at resolution (CR 608.2b/c)** — a spell with MULTIPLE
  independent targets fizzles only if EVERY target is now illegal; with some still
  legal it resolves affecting just those. Opt-in def flag `independentTargets`:
  RESOLVE_TOP_OF_STACK re-runs `validateTargets` PER SINGLE TARGET (+ per-target
  `targetingRestrictionError`), keeps the survivors, fizzles only when none remain,
  and passes the survivor list to resolveEffect (which must iterate/skip — they
  already do: `targets.flatMap(destroyPermanent)`, division guarded by a live-zone
  check). Default (absent) stays ALL-OR-NOTHING: correct for single-target spells
  and for relational/paired targets (an exchange, "target player AND target
  creature") where a subset is meaningless — a whole-list re-check. Reference:
  Force of Vigor / Pest Infestation (up-to-N destroy), Pyrokinesis (divided
  damage). Requires `validateTargets` to accept a one-element list (true of every
  "up to N / any number" validator; NOT of exact-count relational ones, which is
  exactly why those keep the default). Choice-at-resolution divided damage (Fury,
  Fire Covenant — targets picked in the resolution choice, not persisted) never hit
  this path and need no flag.
- **Cross-card ability grafting** ("permanents you control with a marker counter
  have all activated abilities of cards exiled with ~" — Agatha's Soul Cauldron its
  first client): a permanent grants the ACTIVATED abilities of a DYNAMIC donor set
  to a DYNAMIC recipient set, resolution-time (NO stored effect row — the grant is
  recomputed from the exile pool + recipients each time). DECLARATIVE via the
  `graftsExiledAbilities?: {donorTypes, recipientTypes, recipientCounter}` behavior
  flag (mtg/types.ts) — Agatha is `{['creature'],['creature'],'plus1'}`; a new card
  with a DIFFERENT filter gets the mechanic with ZERO core edits (test:
  `graft-and-any-color-flags.test.ts`, an artifact/artifact/`charge` engine). Enabled
  by the two-flavor authoring convention above: `abilities` resolve via
  `abilityTemplateId(donor,key)`, `manaAbilities` via `manaOptionsFor`. Core reads
  the flag through `getCardBehavior` (never an entityId), all keyed off "controls a
  LIVE flag-source" so it's inert for every card lacking the flag: (1) NON-mana
  abilities — an optional `grantedFrom` (donor card TEMPLATE id) rides the
  ACTIVATE_ABILITY payload; enumerate offers the donor pool's abilities for eligible
  recipients, guard validates the grant then resolves the def against `grantedFrom`
  (the RECIPIENT stays the source — its taps/colors/counters gate, its id is the
  minted ability's `source` counter so "this permanent" is the recipient), execute
  mints the donor template. (2) MANA abilities — folded into `manaOptionsFor` as
  `graft_<donor>_<k>` keys; because that function is the SINGLE authority for
  ACTIVATE_MANA_ABILITY AND `planManaPayment`'s source enumeration, a grafted
  mana-dork both activates and auto-plans as a payment source with zero other
  changes (the payoff of "one authority for mana abilities"). (3) "Spend mana as any
  color to activate [matching] permanents' abilities" is a SEPARATE, orthogonal
  `anyColorForAbilities?: {sourceTypes}` flag (Agatha `{['creature']}`) — the
  payment-equivalent `spendAsAnyColor` (colored pips → generic, since one mana of
  any color pays either) applied at the ability's payment. Helpers
  (`activeGraftSources`, `graftDonorTemplates`, `isGraftRecipient`,
  `spendAnyColorForAbility`) live in mtg/utils.ts; "exiled with ~" is an
  `exiledWith:<sourceId>` counter tying the donor to the SPECIFIC granting object
  (a new copy doesn't inherit another's exiles).
- **Token doubling**: def flag `doublesTokens`, consulted inside
  `mintCreatureTokens` (the token chokepoint, itself folded onto the shared
  `mintTokens` spine) — `count × 2^doublers`, Elspeth doubling her own Soldier.
  Never special-case at call sites.
- **Emblems with triggers** (Chandra −7): mint via `mintEmblem(state,
  controllerId, templateId)` (mtg/utils.ts) — it PLACEs a real `types:
  ['emblem']` command-zone entity and `registerPrintedAbilities`, so the trigger
  machinery comes free; battlefield liveness is fine because emblems never
  leave. All 8 planeswalker ultimates use it. Emblems that are pure permissions
  (Wrenn) skip the entity and are just player-anchored rows.
- **On-battlefield-only type change** (Grist): print the full off-battlefield
  truth (`types: ['creature','planeswalker']`) and strip on the battlefield
  with a `staticAbilities` layer-4 modifier (`modifyTypes` filtering
  'creature') — libraries/graveyards/stack see a creature card, the
  battlefield sees only a walker.

### Spell copies & retargeting (MTG, deviation pass)

- **Stack copies are real objects**: `mintSpellCopiesOnStack(state, original,
  controller, count, uniq)` mints token copies directly above the current
  stack top (they resolve first), inheriting cast-time counters but NEVER
  zone provenance (`fromZone`/`stackDestination`/`castWindow` stripped — a
  copied flashback spell must not re-copy or mis-route); the token SBA
  erases them as they leave the stack. Clients: Jaya's emblem (two mandatory
  copies), Sevinne's Reclamation (one optional copy).
- **"You may choose new targets"** = the shared `copy_retarget` system
  choice per copy: `{ target: null }` keeps, `{ targets: [...] }`
  re-validates through the copied card's own validateTargets + universal
  restrictions, `{ cancel: true }` (only when posted `cancelable` — an
  optional copy) removes the copy from the stack.

### Layer-6 timestamps (MTG, deviation pass)

- `hasKeyword` folds layer 6 in TIMESTAMP order (CR 613.7): printed
  baseline, then grants / removals / "loses all abilities" oldest→newest —
  the latest wins. Shore Up cast after Shadowspear's strip re-grants
  hexproof; re-equipping an elked creature re-grants.
- Timestamps: `registerModifier` rows carry `counters.grantSeq`
  (auto-stamped); attachment-borne grants read the LIVE source's
  `attachedSeq` (stamped at every attach site — the grant's timestamp is
  the ATTACH, not the equipment's entry); "loses all abilities" stamps
  `abilitiesLostSeq` beside the flag. Unknown age folds as OLDEST
  (conservative). New keyword-granting statics should be timestampable —
  route one-shot grants through registerModifier.

### The cast-window pattern (MTG, deviation pass)

- A "cast it right now, during this resolution" permission (madness CR
  702.35a, Chandra ToD's +1) is a choice whose ANSWER is the full
  CAST_SPELL payload. The poster stamps `castWindow = turnNumber` on the
  card (one-shot legitimacy); the answer is pre-flighted through THE
  CAST_SPELL guard itself with `payload.window: true` — window mode skips
  freeze/priority/timing but keeps zone legality, prohibitions
  (`prohibitCast` statics still beat the window: can't-beats-can), costs,
  and targets. The resolver emits the CAST_SPELL; execute consumes the
  stamp. Decline arms carry the card's consequence (madness → graveyard,
  Chandra → 2 damage each opponent + impulse-grant retraction). One
  authority, zero duplicated validation.
- Turn-long "you may play it this turn" impulses (Emberheart, Roku, Jaya
  −1) are NOT windows — the printed effect really does last the turn.

### Targeted triggers & reflexive riders (MTG, deviation pass)

- **"Becomes the target of a spell or ability" → `becameTargeted` (utils)**:
  THE shared detector for Valiant (Heartfire/Emberheart), Leovold, Nadu,
  Phantasmal Image's skittish clause, and Bonecrusher's Stomp. The card still
  declares the events in its own `on:` (static): `['SPELL_CAST',
  'ACTIVATE_ABILITY']`, plus `'ABILITY_TARGETED'` when it must also see
  TRIGGERED-ability targets (a full "spell OR ability" card). In the handle,
  `becameTargeted(state, self, action, opts)` returns the DISTINCT targeted ids
  that qualify — empty ⇒ don't fire. `opts.by` = `'you'` / `'opponents'` /
  `'any'` (actor relationship); `opts.spellsOnly` for "target of a spell" only
  (Bonecrusher); `opts.match(state, id, controller)` picks which targets count
  (default `self`; Leovold = you-or-your-permanents; Nadu = your-creatures).
  It centralizes the FOOTGUN — the actor is `action.payload?.playerId ??
  action.playerId` (triggered abilities carry it in the payload, casts in
  `action.playerId`); deriving it by hand misreads every ABILITY_TARGETED
  event. Rate-limiting (Valiant's once/turn, Nadu's twice/turn/creature) and
  the effect stay on the card.
- **THE TARGETED-TRIGGER PATTERN**: a triggered ability that targets ("Blood
  Artist … target player", Chandra's emblem, reflexive damage riders) is
  minted onto the stack BY ITS HANDLE with `targetsPending: true` — keeping
  APNAP/LIFO order exact, because mints happen inside the firing's group
  replay — and the handle posts a choice alongside. The choice's resolver
  calls `stampTriggerTargets` (utils), which stamps targets onto the first
  still-pending instance (FIFO answers match FIFO mints) and emits the
  semantic **ABILITY_TARGETED** event, so "becomes the target" triggers
  (Leovold) see triggered-ability targets exactly like CAST_SPELL /
  ACTIVATE_ABILITY payload targets. The choice freeze guarantees the ability
  can neither resolve nor be responded to before its targets exist. An
  optional ("may") targeted trigger declines by REMOVING the pending mint
  from the stack (She-Hulk). THE AIM CHOICE MUST DECLARE `targeted: true`
  (MtgChoiceDef) — liftInlineChoices layers the universal CR 115 restrictions
  (`targetingRestrictionError`: shroud/hexproof/protection) over its
  validateAnswer at that one chokepoint, so illegal targets are rejected AT
  SUBMIT time instead of fizzling at resolution (batch 10: Bristly Bill
  wearing his own Lightning Greaves was offered as his own aim target and the
  counter silently vanished). Enforced pool-wide by
  `stamp-family-targeting-lint.test.ts` (membership detected mechanically via
  stampTriggerTargets' loud no-pending throw). When a fizzle DOES happen,
  RESOLVE_TOP_OF_STACK now emits the semantic **STACK_FIZZLED** event
  ({entityId, templateId, name, controllerId, targets, reason}) — the client
  log renders it, so a fizzle is never silent.
- **"Creatures you control have [became-targeted trigger]"** (Nadu): a GLOBAL
  trigger on the granter over the `becameTargeted` detector (above) is
  functionally faithful — the granted ability only exists while the granter is
  on the battlefield. Nadu uses `{by:'any'}` (ANY targeting fires it) with a
  match for creatures YOU control (vs Leovold's `{by:'opponents'}` +
  you-or-your-permanents). Twice-per-turn-PER-CREATURE rides an
  `activations_<key>` counter (the `activations_` prefix is swept to 0 at
  cleanup each turn — the Emberheart Valiant "first time each turn" latch). One
  event may hit several of your creatures: process each DISTINCT one under its
  cap against `deck[i]` by qualifying index so simultaneous reveals stay
  sequential under a single snapshot (sibling moves of distinct card ids never
  collide) — no per-creature stack mint needed.
- **Reflexive triggers** ("When you do, …"): the spell/ability is UNTARGETED;
  the rider mints via the targeted-trigger pattern during resolution
  (Faebloom Trick's tap, Ajani Avenger's red rider, Minsc's hurl). An empty
  target universe = no mint, and the spell itself can never fizzle on the
  rider's account.
- **"One or more X die" triggers** (Ajani, Nacatl Pariah): the machinery
  fires per event; answering the batch's first choice CONSUMES sibling
  firings' choices (the resolver removes them) — one decision per batch.
- **The token-minting spine** (`mintTokens`, dsls/shared.ts): THE single owner
  of the goldens-sensitive id scheme `token_<templateId>_<controllerId>_<base>`.
  MTG's `mintCreatureTokens` and Hearthstone's `SUMMON_TOKEN` both fold onto it
  (each passes an `emitToken(id, index)` callback with its own entity shape +
  enter/register logic); the spine owns the one `mintFromSeq` read, the id
  derivation, the count loop, and the single `bump`. Promote a new game's token
  mint here — never re-derive the id string.
- **Reflexive token mints are collision-proof BY CONSTRUCTION** (simultaneity
  law, spec §4.1a): a trigger whose handle returns `mintCreatureTokens` DIRECTLY
  is *reflexive*. Two sibling mints of the SAME token template in one settle
  batch — two DIFFERENT source cards off one event, or one card firing several
  times — are computed against ONE `entity_seq` snapshot and would once have
  collided (duplicate-id crash) when each replayed in its own dispatch. THE
  INVARIANT NOW: a reflexive-trigger mint passes its firing ordinal —
  `mintCreatureTokens(state, tpl, controller, n, { uniq: index })` — and the
  spine APPENDS `uniq` beyond the base scheme (`collectTriggerFirings` hands each
  firing a distinct `index` within a pass, so sibling ids can never coincide).
  **Rule for new clients**: any reflexive trigger handle minting tokens passes
  `{ uniq: index }`; that is the whole fix — sibling same-template token mints
  cannot collide. A LONE mint (an ability/spell `resolveEffect`, a `resolveChoice`,
  an ETB replacement — each its own dispatch with a fresh seq) omits `uniq` and
  keeps the EXACT documented `token_<template>_<controller>_<base>` id. Token
  mints therefore NO LONGER need the stacked Doomed-Traveler pattern for
  collision safety. (Saheeli, Sublime Artificer's Servo trigger stays on the
  stacked form — `saheeli_sublime_artificer/card.ts` `artistry` — for
  respondability and consistency with Third Path Iconoclast, not because it must:
  `resolveEffect`'s lone mint is already safe.)
- **Reflexive DRAW is still a hazard**: bare sibling `DRAW_CARD`s in one batch
  read the same library top (one draw lost) — `drawTopCard` has no `uniq`
  disambiguator. A multi-firing draw trigger still uses the **Doomed Traveler
  stacked-trigger pattern** (the handle `mintAbilityOnStack`s an `activated:false`
  ability, firing `index` as the `uniq`, whose `resolveEffect` draws — each
  resolves in its own dispatch reading a fresh top; Psychic Frog's combat draw).
  Purely additive counter pokes (a relative `add` to health — Witherbloom's
  drain) are batch-safe and may stay reflexive.
- **"Until your next turn" = `expiresAfterTurn: turnNumber + 1`** (removed at
  the cleanup of the turn BEFORE yours — active through the opponent's whole
  turn, gone before you act). The old `+2` stamp was an off-by-one that
  survived through your next turn.
- **"Entered the battlefield this turn"** reads the `enteredOnTurn` stamp
  (written for every permanent at the entry chokepoint) — summoning sickness
  is NOT a proxy (it persists into the opponent's turn).
- Costs paid at ACTIVATION, never resolution: `sacrificeSourceCost` and
  `returnSourceToHandCost` (Recurring Nightmare) — countering the ability
  keeps costs paid (CR 601.2h).

### Wave 10a subsystems (MTG)

- **Extra turns**: `ResolvedTurn.activePlayerId` (engine, user-approved) lets
  resolveTurn override round-robin; the MTG `extra_turns` counter keeps the
  ending player seated and the untap step debits one per extra turn taken.
- **Zone-leave provenance**: replaceAction rewrites every MOVE_ENTITY off the
  battlefield ONCE (payload marker `zc`) into [marked move, LEFT_BATTLEFIELD
  {entityId, fromPlayerId, toField, templateId}] — the single chokepoint for
  "left the battlefield" observers. LEFT_BATTLEFIELD bumps
  `permanents_left_this_turn` (revolt — Fatal Push reads it at resolution;
  untap resets); Titania-style triggers key on the event payload.
- **Graveyard-entry event ("put into a graveyard from anywhere")**: the SAME
  replaceAction chokepoint that stamps `diedOnTurn` on every graveyard-bound
  MOVE_ENTITY (`gt` marker) also emits a semantic `CARD_PUT_INTO_GRAVEYARD`
  {entityId, toPlayerId (whose graveyard), templateId, fromField}, trailing the
  move so observers see the card already in the graveyard. Because deaths,
  discards, mills, countered spells and resolution terminals ALL funnel through
  that one move (the `gy_to_exile` insight), one event unifies every path.
  Reference: **Moonshadow** (mtg/cards/<id>/card.ts) — a `feed` trigger `on:
  'CARD_PUT_INTO_GRAVEYARD', coalesceBatch: true` that fires while it has a
  −1/−1 counter (`plus1 < 0`) and any card in the batch is a permanent
  (`isPermanentType`) entering its controller's graveyard (`toPlayerId ===
  loc.playerId`), removing exactly ONE counter — the printed "one or more …
  remove A counter" (CR 603.2a). Because one move dispatches per card, the
  batch-wide condition is checked over `payload.coalescedActions`, not the
  first action (see "Batch-once triggers"). **Worldspine Wurm** (a printed
  REPLACEMENT — "if ~ would be put into a graveyard, shuffle it in instead")
  reuses the `shuffleBackToLibrary` replacement (its death tokens still fire —
  handleDeath runs on CREATURE_DIED, BEFORE the redirected move); the card never
  reaches the graveyard, which is faithful for a replacement.
- **Self-graveyard-entry TRIGGER ("when ~ is put into a graveyard from
  anywhere")** — for a genuine TRIGGER (the card DOES reach the graveyard and
  the ability goes on the stack, respondable — a reanimation window), a card
  authors an ordinary `triggers: { … on: 'CARD_PUT_INTO_GRAVEYARD', handle:
  gated on payload.entityId === self … }` on its def. There is no register-on-
  play moment (a discard/mill must fire it too, and the source was never in a
  trigger-live field), so `collectBuriedGraveyardTriggers` (mtg/index.ts,
  companion to `collectTriggerFirings`) treats the JUST-BURIED card as
  momentarily live for ITS OWN entry-trigger only: it scans the batch's
  `CARD_PUT_INTO_GRAVEYARD` events, looks up the buried card's def, and fires
  its matching triggers through the SAME apnap ordering (→ a real stack object).
  Narrow event-scoped liveness — NOT general graveyard-resident triggers, NO
  persistent effect row. No double-fire: a battlefield-registered copy of the
  trigger is skipped by the normal collector once the source sits in the
  graveyard (not a live field, not `looksBack`). Reference: **Emrakul, the Aeons
  Torn** — `shuffle_home` mints an ability that at RESOLUTION moves the owner's
  whole graveyard → deck + `shuffleField`; a reanimation in response pulls
  Emrakul out first, so it isn't among the shuffled cards (correct).
- **Library-search event** ("whenever an opponent searches their library"):
  `postLibrarySearch` (mtg/utils.ts — THE search chokepoint every fetchland/tutor
  funnels through) emits one semantic `LIBRARY_SEARCHED {playerId: searcher}` per
  search, alongside the reveal and the search choice. Reference: **Wan Shi Tong,
  Librarian** — a `research` trigger `on: 'LIBRARY_SEARCHED'` gated
  `searcher !== controller` (an opponent) that adds a +1/+1 counter (relative
  `add`, batch-safe) and draws. (Its ETB — X +1/+1 counters + draw floor(X/2) —
  is the Walking Ballista resolveSpell shape reading `counters.x`; flash =
  `validateCast: () => true`.)
- **Library-entry event ("put into a library from anywhere")**:
  `CARD_PUT_INTO_LIBRARY {entityId, toPlayerId (whose library), templateId,
  fromField}`, the library twin of CARD_PUT_INTO_GRAVEYARD. Emitted at the
  replaceAction chokepoint for every MOVE_ENTITY whose destination is `deck`
  and whose PRE-move source is NOT `deck` (a reorder within the library is not
  "put into a library from anywhere"), via the same marker-and-recurse shape as
  `gt`/`zc` (`li` marker), trailing the move so observers see the card already
  in the library. Tucks, Timetwister-style shuffle-ins, and top/bottom-of-library
  effects all funnel through the one move.
- **Batch-once triggers (CR 603.2a, "one or more … → fixed output")**: a
  trigger def can set `coalesceBatch: true` (shared `EffectBehavior` +
  mtg/types.ts trigger type). `collectTriggerFirings` (dsls/shared.ts) then
  fires that trigger AT MOST ONCE per settle-batch no matter how many matching
  actions occurred, handing the handler the FIRST match with
  `payload.coalescedCount = N` injected (so "for each" variants can still read
  the count). One settle-batch = one MTG event (separate resolutions settle
  separately), which is exactly CR's "one or more" grain. Opt-in, so Hearthstone
  and every existing per-event trigger are untouched. References: **Wan Shi
  Tong, All-Knowing** — a `librarize` trigger `on: 'CARD_PUT_INTO_LIBRARY',
  coalesceBatch: true` minting TWO `spirit_wst_token`s once per batch (a
  four-card Timetwister makes 2 Spirits, not 8); **Moonshadow** (remove A
  counter per graveyard-fill batch); **Marauding Mako** (put THAT MANY counters
  = count of the controller's own discards in the batch, via `coalescedActions`);
  **Inti, Seneschal**'s `surge` (exile THE TOP card once per discard batch);
  **Ajani, Nacatl Pariah**'s `vengeance` (one transform choice when one or more
  other Cats die — replacing an older sibling-choice-dedup hack). Wan Shi Tong's
  ETB is the
  **targeted-trigger tuck** shape (Faebloom Trick lineage): an `aim` choice
  (controller targets a nonland permanent) stamps a `tuck` ability
  (`activated:false`) whose resolveEffect posts a `place` choice to that
  permanent's OWNER (top-2 / bottom), then moveEntity into the owner's library.
- **Subtype block restriction** (`blockRestrictSubtype: <Subtype>` on a card
  def): "can't block or be blocked by creatures without this subtype" — the
  `shadow` shape but one-sided and subtype-keyed, checked from both sides in the
  `declare_blockers` validateAnswer against `currentSubtypes` (effective types).
  Reference: **spirit_wst_token** (`blockRestrictSubtype: 'Spirit'`).
- **Graveyard-LEAVE tracking** (Gau's "a card left your graveyard this turn"):
  the symmetric replaceAction chokepoint — a MOVE_ENTITY whose PRE-move source
  is a graveyard and destination is elsewhere bumps that graveyard owner's
  `cards_left_graveyard_this_turn` counter once (`gl` marker), reset each turn.
  Ungated like `permanents_left_this_turn` (a general per-turn tracker), so it
  covers reanimation/flashback/escape/recall uniformly. Gau reads it at
  END_STEP_BEGAN (its `rampage` deals its current power to each opponent) and
  grows via a `rage` DECLARE_ATTACKERS +1/+1 counter trigger.
- **Storm**: def flag `storm` — CAST_SPELL's execute mints one stack copy per
  spell cast before it this turn (sum of `spells_cast_this_turn`, exact
  because casts are serial), ABOVE the original, each with a copy_retarget
  choice. Copy-CHAINS (Chain Lightning) are resolution choices paying via
  `planAndPay` (CR 601.2g applies to mid-resolution payments — mana
  abilities may be tapped while paying; Spell Stutter's ransom upgraded to
  the same helper).
- **Coin flips**: GENERATE_RANDOM + a `then` continuation action reading the
  injected `_random` (COIN_FLIP_DAMAGE — Mana Crypt); seed-deterministic.
- **Card-specific roll follow-ups → `CARD_CONTINUATION` trampoline**:
  `GENERATE_RANDOM.then` dispatches its follow-up by ACTION TYPE through the
  engine queue, so every roll follow-up must be a REGISTERED action — which used
  to force card-named continuations (CRABOMINATION_EXILE) into the core action
  registry. THE SEAM: one generic internal action `CARD_CONTINUATION`
  (`mtg/actions.ts`, `internalOnly`) carries `{templateId, key, ...params}`,
  looks the card def up via `getBehaviorByTemplateId`, and invokes its
  `continuations[key](state, action)` (a `Record` on `MtgCardDef`) with the roll
  on `payload._random`; a missing template/key throws loudly. A card names it as
  its `then` via `cardContinuation(templateId, key, params)` (mtg/utils.ts), so
  the follow-up lives ON the card. References: Crabomination's `exile`, Urza's
  Bauble's `reveal` (migrated 2026-07-12 — the last card-flavored continuation
  in core: it named the bauble's own choice template inside the registry).
  GENERIC multi-card random continuations (data-driven payload, no card name)
  STAY in core — DISCARD_AT_RANDOM, IMPULSE_RANDOM_GRAVEYARD,
  IMPULSE_TOP_OF_LIBRARY, COIN_FLIP_DAMAGE. New-client rule: roll follow-ups go
  in `continuations`, never a new registry action.
- **Infect / poison**: def flag `infect` routes player damage to poison
  counters and creature damage to -1/-1 (negative plus1, layer 7d) inside
  applyMtgDamage; the ten-poison SBA was already live. Blightsteel's
  "graveyard from anywhere → shuffle home" is a printed def-data replacement
  (`shuffleBackToLibrary`) in replaceAction — the rewritten move targets
  'deck', so it cannot re-match.
- **Win conditions**: `winOnEmptyDraw` def flag consulted by DRAW_CARD's
  empty-library branch (Jace WoM — win replaces the decked latch);
  Thassa's Oracle wins during trigger resolution (devotion via
  `devotionTo`, leftover cards bottomed with the subset shuffle).
- **The monarch**: global `monarch` counter; `becomeMonarch` emits ONLY the
  crown + MONARCH_CHANGED. The crown-steal RULE (combat damage to the MONARCH
  crowns the dealer — CR 720.5, gated on `targetId === monarch`) is a STANDING
  player-anchored row (`mtgCrownStealRow`) seeded ONCE at game construction
  (onSetup + the test builders), inert until someone is crowned. It is seeded,
  not lazily added by `becomeMonarch`, because that lazy fixed-id ADD_EFFECT was
  not batch-safe: under the simultaneity law a batch of crownings (Forth
  Eorlingas fires once per connecting attacker; two creatures hitting the
  monarch) is FIFO-drained, so each entry's execute saw the pre-crown state and
  re-added the same-id row — the second threw. Seeding removes the add entirely;
  a batch now just re-sets the same counter (harmless). The monarch draws in
  end.onEnter. Palace Jailer's exile rides a row anchored to the JAILED card in
  exile (inherited zone), released on MONARCH_CHANGED.
- **Tokens "tapped and attacking"** (Adeline's `muster`, Gut's `raid`): mint via
  `mintCreatureTokens(..., { enterCounters: { tapped: true, attacking: true, attackTarget: '' } })`
  — `enterCounters` land AFTER the entry reset, replicating what DECLARE_ATTACKERS
  stamps, so the token joins the current combat (2-player: `attackTarget: ''` =
  the defending player). Fired from a `DECLARE_ATTACKERS` ("whenever you attack")
  trigger. Gut adds an OPTIONAL cost: the trigger posts an inline choice offering
  `{ decline }` or `{ sacrifice: <another creature or artifact> }` (sacrifice via
  CREATURE_DIED / move-to-graveyard), minting the Skeleton only on sacrifice.
- **Delayed "this turn" trigger** (Forth Eorlingas' monarch payoff): register a
  `dynamicOnly` trigger row via `addEffect` (NOT `addTrigger`, which drops
  `counters`) with `counters: { untilEndOfTurn: true }` so cleanup expires it;
  player-anchored (sweep-proof) and keyed on the SPELL INSTANCE id so two copies
  don't collide. Note it fires once per matching event (per connecting attacker),
  which is why its payoff (`becomeMonarch`) must be batch-safe.
- **Player-anchored trigger rows now FIRE** (shared.ts): the firing collector
  honors `alwaysLiveAnchors` symmetrically with the sweep — synthetic
  `{ id: playerId }` self; handles must not read entity fields off it.

### Wave 10b subsystems (MTG)

- **THE WARD PATTERN**: `wardChallenges(state, actor, targets, stackId,
  kind)` is called from every targeting site's execute (CAST_SPELL,
  ACTIVATE_ABILITY, stampTriggerTargets); each warded opposing target posts
  a `ward_ransom` pay-or-counter (planAndPay, or SPELL_COUNTERED /
  removeEntity for abilities). Printed `ward: N` def data + modifier
  `grantWard` (equipmentDef's `grantWard` opt), collected by `wardValues`.
  `wardLife: N` def data (Sedgemoor Witch) posts the SAME template with a
  `life: true` flag that switches its payment arm to a health check/deduction.
- **Evasion def-data variants**: `minBlockers: N` — parametric menace
  ("can't be blocked except by N or more"), validated in DECLARE_BLOCKERS
  beside the menace count check (Troll of Khazad-dûm). `cantBeBlocked` is
  the grantable keyword form.
- **Protection**: from a COLOR = `protection_from` rows (targeting via
  `targetingRestrictionError` + damage via `applyMtgDamage`); from
  EVERYTHING = the `protection_everything` permission row (The One Ring);
  from YOUR OPPONENTS (Figure of Fable's Avatar) = granted
  `hexproof`+`cantBeBlocked` (the targeting/blocking halves) + a
  `protection_from_players` permission row honored by `applyMtgDamage`
  (damage from opponent-controlled sources prevented).
- **Standing exile-cast grants** (airbend, cascade hits, hideaway): locate
  via the IMPULSE path — `impulsePlayableBy` + `impulseTurn` (9999 = "while
  exiled"; `grantedCastTurn` is SINGLE-turn — grantedCastActive checks
  equality, the latent Appa bug) — and price via `grantedCastCost`
  ({2} airbend, '0' cascade/hideaway); cast with `method: 'granted'`.
- **Cascade** (`cascade: true`): a CAST-executor rider like storm — the
  executor computes the deterministic reveal-until-cheaper-nonland exile
  set and posts the shared `cascade` choice (free-cast stamps on the hit;
  the rest bottoms via moveEntity-append + `shuffleFieldAction({entityIds})`,
  the Once-Upon-a-Time random-bottom idiom).
- **"When you cast THIS spell" cast-riders** (`exileColoredOnCast`, Ugin, Eye
  of the Storms): a per-card def flag consulted in the SAME CAST_SPELL execute
  slot as storm/cascade — when set, the executor posts the card's own
  triggered-ability rider (`postUginColoredExile` → a targeted `exile_colored`
  ability + `aim` choice, keyed to the just-cast spell on the stack as source).
  Gated on the flag ⇒ inert (golden-neutral) for every other card. Ugin's
  battlefield "whenever you cast a colorless spell" trigger shares the SAME
  helper (source = Ugin), so both faces of the effect are one declinable
  targeted trigger (She-Hulk decline: `removeEntity` the pending mint).
- **Mana-ability cost riders**: `sacrificePermanent: {subtype}` ("Sacrifice
  a Forest:", Orcish Lumberjack) — the chosen id rides `payload.sacrifice`;
  fixed multi-color combinations enumerate as ability KEYS (Birds' five
  colors, Lumberjack's RRR/RRG/RGG/GGG) — there is still no general
  player-chosen-combination seam.
- **Improvise** = delve's twin: def flag + the `tapArtifacts` payment kind;
  each tapped artifact pays {1} of generic (computeCastCost adds the
  component and the reduction together).
- **Convoke** (Hogaak) = `convoke: true` + `payment.convoke: [{id, pays}]`.
  UNLIKE delve/improvise (generic-only), a tapped creature pays {1} OR one pip
  of ITS OWN COLOR — computeCastCost removes the colored/hybrid pip via
  `payConvokePip` (exact colored first, else a hybrid containing the color) and
  folds generic-convoke into the reduction. The `convoke` payment kind taps the
  ids. Pairs with **`cantSpendMana`** (Hogaak's "you can't spend mana"): the
  CAST guard rejects any nonempty `quote.mana` after convoke/delve, so the free
  costs must cover the WHOLE cost. Cast-from-graveyard = `graveyardCasting:
  { method: 'default' }`.
- **Emerge** (Crabomination) = an `alternateCosts.emerge` entry whose `cost`
  carries `sacrifice: {type:'artifact', count:1}` + a computeCastCost special-
  case that, gated to `method==='emerge'`, reads the chosen sacrifice
  (`payment.sacrifice[0]`, still on the battlefield at quote time) and folds
  its `manaValue` into the generic reduction (`reduceGeneric`). The `sacrifice`
  cost component does the actual sac; the special-case only discounts. Inert for
  every other method → golden-neutral. "Cast ONE of several exiled cards free" =
  stamp `grantedCastCost:'0'`+group id on each, plus a `dynamicOnly` SPELL_CAST
  latch trigger that strips the free-cast from the group's siblings once one is
  cast (the single-use enforcement). Move the cards to the CASTER's exile
  partition (not `impulsePlayableBy`) so `locateCastableCard` names the caster as
  beneficiary WITHOUT leaking land-PLAY permission (the grant is "cast a spell").
- **Delayed one-shot rows** (the upkeep batch): a `kind:'trigger'` row
  anchored to a PLAYER (fires via the alwaysLiveAnchors symmetry) or to the
  card itself in an inherited zone, self-removing in its handler — Baubles'
  next-upkeep draw, Memory Jar's end-step restoration, Squee's upkeep
  return, rebound's recast window.
- **Rebound** (CR 702.87): CAST stamps one-shot `reboundOnResolve` for
  hand casts; the RESOLUTION terminal (only) exiles and consumes the stamp
  — countered/fizzled rebound spells still hit the graveyard; the recast is
  a next-upkeep cast window (madness's shape).
- **Damage division**: announced at cast (`payload.division`, guard-checked
  against `damageDivision` def data, persisted like targets) or chosen when
  a reflexive trigger stacks (Fury's divide choice stamps division +
  targets onto the pending ability).
- **Exhaust** = ability flag; `exhausted_<key>` latch that nothing resets.
- **Protection from everything** (The One Ring) = a player-anchored
  permission row enforced at targetingRestrictionError (untargetable) and
  applyMtgDamage (damage prevented).

### Wave 10b batch 2 (MTG)

- **Hybrid mana**: '(WB)' pips in cost strings (`ParsedCost.hybrid`);
  payment expands every assignment (`expandHybridCosts`) and takes the
  first payable one — payMana / payPools / planManaPayment all expand at
  entry. resolveManaCost must PRESERVE hybrids through its rebuild (the
  bug the Lurrus test caught). Mana value: one per hybrid pip; colors:
  both.
- **Effect-side mana production**: `addFloatingMana(playerId, pips, poolId?)`
  (mtg/utils.ts) is THE chokepoint for mana ADDED by an effect (Dark Ritual,
  Manamorphose, Chandra's +1, Firebending). It emits the internal
  `ADD_FLOATING_MANA`, a RELATIVE append (MODIFY_COUNTER 'add' concatenates
  string counters) so two productions against one snapshot both land (spec
  §4.1a). Never hand-roll a `set` of "pool + pips" — that clobbers. `poolId`
  targets a restricted / combat pool. (Payment-side pool arithmetic — the
  ACTIVATE_MANA_ABILITY / CAST executors — stays inline: it is a single
  execute doing cost+production together, no sibling-clobber surface.)
- **Keyed restricted pools**: `payPools(pools[], cost)` pays across N
  ordered pools (most-restricted first, general last); CAST's executor
  uses [legendary-restricted, creature-restricted, artifact-restricted,
  general] with exact per-pool remainders. Mana abilities declare
  `restriction: 'creature'|'artifact'|'legendary'`; ACTIVATE_MANA_ABILITY routes to the
  matching counter (Mishra's Workshop → `floating_mana_artifact`,
  Delighted Halfling → `floating_mana_legendary`). Adding a pool = one
  counter decl (index.ts) + the restriction union (types/utils/actions) +
  a `forXSpell` gate on planManaPayment (the pool is excluded unless the
  spell qualifies) + its slot in the payPools array. **Uncounterable
  rider** (Delighted Halfling): CAST_SPELL's executor diffs the legendary
  pool before/after payment; any spend stamps `cantBeCountered` on the
  spell instance, and `targetStackSpell` rejects that instance as a
  counter target — one check covers every counterspell.
- **X-cost activated abilities** (Candelabra of Tawnos): ACTIVATE_ABILITY
  detects an X pip in the (folded) ability cost and resolves it against
  `payload.x` with `resolveManaCost` — the same helper and non-negative-
  integer contract X spells use; guard and execute resolve identically
  (pure). An `xTargets` ability flag binds `targets.length === x` at
  ACTIVATION only; per-target legality stays count-agnostic in
  `validateTargets`, so resolution re-validation (which has no x) fizzles on
  a target that became illegal, not on count. Enumerate offers an x=1 probe;
  clients compose larger X. NOTE the engine-wide multi-target convention:
  RESOLVE_TOP_OF_STACK treats `validateTargets` as all-or-nothing, so if a
  chosen target leaves in response the whole ability fizzles (CR would
  resolve for the survivors) — a shared limitation, not Candelabra-specific.
- **Mana ability with a "tap another permanent" cost** (Urza, Lord High
  Artificer's "Tap an untapped artifact you control: Add {U}"): a `tapPermanent:
  {type}` mana-ability flag — the chosen permanent id rides `payload.tapCost`,
  ACTIVATE_MANA_ABILITY validates/taps it, and the source is spared via `noTap`. Never
  auto-planned (tapping a permanent is a deliberate resource, like sacrifice).
- **Shuffle-then-act-on-the-new-top** (Urza's {5}): you cannot read the
  post-shuffle top in the same pass (the shuffle hasn't applied yet). Emit
  `shuffleField` then an EXECUTE-time action (here `IMPULSE_TOP_OF_LIBRARY`)
  that reads `deck[0]` when it runs — FIFO sequencing threads the shuffled
  state into it, exactly like the mulligan's shuffle→DRAW_CARD. `free` also
  stamps `grantedCastCost:'0'` for "play it without paying its mana cost".
- **Targeted "mana" ability that isn't a mana ability** (Deathrite Shaman):
  an activated ability that adds mana but ALSO targets is NOT a mana ability
  (CR 605.1a) — it uses the stack like any other activated ability. Model all
  such abilities as ordinary `abilities:` entries; the mana is produced on
  RESOLUTION. "Add one mana of any color" is a resolution-time color pick via
  the shared `anycolor`/`attune` inline-choice shape (validate `{color: WUBRG}`,
  resolveChoice produces via `addFloatingMana(chooser, color)` — the mana
  chokepoint; see §mana below). Graveyard-card targets use the
  reanimation validator shape (`graveyardCardTarget` in mtg/cards/<id>/card.ts) and are
  NOT enumerated (enumTargetUniverse omits graveyards — shared with reanimation).
- **Top-of-library casting** (Bolas's Citadel): the `castFromLibraryTop`
  behavior flag (`{method:'citadel', costMode:'life'}`) — locate accepts the
  named method for deck[0] while `controlsLibraryTopCaster`, `libraryTopCostMode`
  prices it life-for-mana in computeCastCost, and PLAY_LAND's deck-top branch
  gates on the same flag. Generic (no entityId): any card with the flag works.
- **Temp full-copies**: transformTo (same object, no re-entry — CR 707) +
  `counters.revertTo`, reverted by a cleanup sweep. Shifting Woodland,
  Saheeli's −2 (plus an 'artifact in addition' layer-4 row).
- **Companions are maindeck-only** (user decision): battlefield text
  complete (Lurrus's 'dreamden' graveyard recast via the generic
  `graveyardRecast` flag — see below, Lutri's entry copy, Zirda's
  `reduceAbilityCost` fold with the one-mana floor); companion-zone casting
  awaits a sideboard concept.
- **Graveyard recast — once per turn** (`graveyardRecast` flag): "once during
  each of your turns, cast a permanent spell (MV ≤ cap) from your graveyard" —
  Lurrus (`{'dreamden',2}`) and Serra Paragon (`{'paragon',3,playLand,rider}`).
  The flag carries the method string, MV cap, optional land-play, and optional
  exile-and-gain rider; core consults `availableGraveyardRecast(ers)` /
  `availableGraveyardLandRecaster` (utils.ts) — never an entityId. The
  once-per-turn latch is derived as `activations_<method>` (auto-reset by the
  `activations_` cleanup). A new card gets the mechanic with zero core edits.
- **Reconfigure** (Lion Sash): attach/unattach sorcery abilities writing
  attachedTo/attachedSeq; a self-targeting layer-4 row strips 'creature'
  while attached; the boost is an aura row reading the Sash's counters.
- **Ability cost reduction — OPT-IN floor** (`foldAbilityCostReduction`):
  `reduceAbilityCost` (blanket, Zirda) / `reduceAbilityCostFor` (scoped —
  Forensic Gadgeteer: artifacts; **Mutagen Man**: artifact TOKENS). The "can't
  reduce below one mana" clause is `abilityCostFloor: true` on the reducer, and
  the fold enforces the min-1 floor only when a *contributing* reducer carries
  it — so Mutagen Man (no clause) drops a {1} token ability to {0} while Zirda /
  Forensic keep their floor. Scoped reducers fire only when the activation
  source is known (the ability's source permanent).
- **Attack tap-for-effect** (Myr Battlesphere): a DECLARE_ATTACKERS trigger
  gated `attackerIds.includes(self.id)` posts a "tap any number of Myr you
  control" choice (validated: distinct, untapped, subtype Myr, not the
  now-tapped attacker itself). resolveChoice taps them, `registerModifier`s a
  **magnitude-carrying** +X/+0 (`counters: { x }`, read back via the
  calculatePower effect arg — the sash_boost shape) UEOT, and deals X to the
  attack OBJECTIVE (`attacker.counters.attackTarget ‖ the defending player` —
  the trample-objective read from assignCombatDamage). X = 0 (declined) → no-op.
- **Bestow** (Springheart Nantuko, Detective's Phoenix): an enchantment
  creature castable as an Aura. `bestow: MtgCostComponents` def field is the
  MARKER (the SBA/validateTargets/resolveSpell branch on it); the card ALSO
  carries an `alternateCosts.bestow` entry (what the cast pipeline prices/pays,
  method `'bestow'`). validateTargets branches on `self.method` — default cast
  wants no target, bestow wants one creature. resolveSpell = enterBattlefield +
  set `attachedTo` (bestow) or clear it (normal — clean state after a bounce).
  `bestow_strip` (self-targeted layer-4, the reconfigure shape) removes
  'creature' while attached → it's an Aura, not a creature; `bestow_boost`
  (aura, matchTarget on attachedTo) applies the buff (grantKeywords for
  Phoenix's flying/haste). Host leaves → the 704.5m SBA (mtg/index.ts) clears a
  BESTOW permanent's attachedTo instead of binning it, so it becomes a creature
  (CR 702.103h). Statics/triggers register only via a REAL entry — tests build
  bestowed permanents by casting, not hand-placing. Springheart's landfall is a
  `landfallTrigger` posting a "may pay {1}{G}" choice (planAndPay) whose
  yes-arm mints a token copy (`mintTokenCopyOf` — copies the source TEMPLATE,
  so printed abilities ride along; counters don't) of the host, else a 1/1
  Insect. **Collect evidence N** (CR 701.61) is a new `collectEvidence:{value}`
  MtgCostComponents / MTG_PAYMENT_KINDS entry: exile graveyard cards whose
  summed mana value ≥ N (no count — the constraint is the total). Phoenix's
  bestow-from-graveyard is `graveyardCasting: { method: 'bestow' }`. NOT-YET:
  representativePayment doesn't enumerate a collect-evidence subset (which cards
  sum to ≥N is search) — like spree combos, deliberately unenumerated; clients
  compose the payment and the guard validates it.

### Wave 10c volume subsystems (MTG)

- **Landfall** (`landfallTrigger`, mtg/cards/<id>/card.ts): a PERMANENT_ENTERED trigger
  pre-filtered to "a land on the SOURCE-controller's battlefield" (via
  `currentTypes`) — the handler runs with the entered land's id + the
  controller. Bristly Bill's landfall composes it with the targeted-trigger
  pattern (mint + `<cardId>_aim` choice → `stampTriggerTargets`). Reference:
  Bristly Bill.
- **Dig-to-graveyard** (`dig_bin` shared choice + `digMatches`): "reveal top N,
  you may put one matching a filter into your hand, rest to graveyard" —
  ONE parameterized choice template (counters: `ids` comma-joined, `filter`
  'land'|'permanent'|…, `bonus` a subtype whose take gains 2 life). The
  reveal happens at trigger/resolve time; the choice moves cards. Clients:
  Satyr Wayfinder, Town Greeter (Town bonus).
- **Sacrificed creatures fire dies-triggers** (gap fix): `sacrificeSourceCost`
  in ACTIVATE_ABILITY now routes a CREATURE source through **CREATURE_DIED**
  (not a bare move), so its `handleDeath` runs (Haywire Mite's lifegain);
  noncreature sacrifice sources (fetchlands, Map) keep the plain move.
- **`channel` is card-type-agnostic** — CHANNEL_CARD has no land restriction,
  so any card with a `channel` field gets a "discard this card from hand:"
  activated ability. Harvester of Misery is the first non-land client
  (a creature's "{1}{B}, Discard this card: target creature gets -2/-2").
  Reused wholesale in the black batch (Grief/Endurance evoke, the shared
  `duress` pick for targeted discard, `impending` for Overlord of the
  Balemurk, X-scaled `generateRandom` discard for Mind Twist).

### Wave 10f mana-spent-to-cast (MTG)

- **`tracksColorsSpent` now stamps two counters** on the spell at cast: the
  existing `colorsSpent` (distinct-WUBRG count, Converge) and the new
  `pipsSpent` (the sorted colored multiset actually paid, e.g. `"RRRRR"`).
  Both are computed from the same before/after diff of the effective mana
  pools in the CAST executor — so hybrid choices and generic-paid-with-colored
  are captured faithfully. Clients: Prismatic Ending / Together as One read
  `colorsSpent`; Vibrance / Wistfulness read `pipsSpent` per ETB mode
  (`[...pips].filter(c=>c==='R').length >= 2` = "if {R}{R} was spent"). The
  counters survive the stack→battlefield move, so ETB triggers can read them.
- **Multi-mode Incarnations** = one creature, two independent self-gated
  PERMANENT_ENTERED triggers, each firing (or not) on its own pip condition —
  no shared choice, no ordering dependency. Reference: Vibrance, Wistfulness.
- **Extra land drops** (`landDropAllowance`, mtg/utils.ts): the PLAY_LAND
  per-turn cap is now a battlefield SCAN, not a hardcoded `>= 1` — 1 plus each
  controlled permanent's `extraLandDrops`, or Infinity if any grants
  `unlimitedLandDrops` (Fastbond). Silenced (`abilitiesLost`) permanents don't
  count — same discipline as mintCreatureTokens' doubler scan. No effect rows,
  no counter surgery; control-correct because it reads the player's board.
  Clients: Fastbond (unlimited), Icetill Explorer (+1).
- **Delirium as a live-gated static** (Dragon's Rage Channeler): a conditional
  continuous ability (4+ card types in YOUR graveyard → +2/+2, flying,
  must-attack) is one `aura: true` modifier whose `matchTarget` gates it live —
  `target.id === source.id && cardTypeCountInGraveyards(state,[controller]) >= 4`.
  Off → the fold selects nothing (no buff, no keywords); on → the whole
  package applies. No threshold plumbing, no re-registration. Contrast the
  goyf CDA (always-on dynamic P/T) — delirium is the *conditional* form.
- **Modifier-granted must-attack**: DECLARE_ATTACKERS now honors
  `hasKeyword(state,c,'mustAttack')` (a modifier's `grantKeywords: ['mustAttack']`)
  alongside the printed `mustAttack` flag — so conditional/temporary must-attack
  (delirium, Ursine's combat buff) works. `mustAttack` isn't a "real" keyword,
  but hasKeyword resolves any string a live modifier grants.
- **Exiled-with tracking** (Keen-Eyed Curator): reuses the `jailedBy` link
  primitive — a card exiled by a permanent is stamped `jailedBy: <sourceId>`,
  and the source scans all exile zones for `c.counters.jailedBy === self.id`.
  The jail cards read this on their LEAVE trigger to RETURN cards; "exiled-with"
  cards read it WHILE ALIVE (Curator counts card types among them for a
  delirium-shaped +4/+4 static; it has NO release trigger, so the cards stay
  exiled forever — correct). The link is *not* the impulse stamp
  (`impulsePlayableBy` is a cast permission, unrelated). Currency Converter and
  Emperor of Bones read the same link: Currency cashes a linked card back for a
  token; Emperor reanimates a linked creature (haste + finality + an end-step
  self-sac via the dash-return row shape).
- **DISCARD_CARD is a live trigger event** (Currency Converter — first client;
  now also Ivora, Marauding Mako, Inti): a trigger with `on: 'DISCARD_CARD'`
  fires when any DISCARD_CARD action dispatches, gated on
  `payload.playerId === controller`. "Whenever you discard one or more cards,
  put that many counters" (Mako) needs no batch count — each discarded card is
  its own DISCARD_CARD action, so `+1` per firing nets the right total (a
  two-card loot → two firings → +2).
- **Cycling IS a discard** (CR 702.29a): CYCLE_CARD's cost-discard now routes
  through a `DISCARD_CARD` action (was a bare `moveEntity` to graveyard) so
  discard-matters triggers fire on cycling. Same end state; goldens unchanged
  (their decks don't cycle). This is what makes Marauding Mako grow when you
  cycle another card.
- **`impulseExile(state, cardId, controllerId)`** (mtg/utils.ts): the shared
  three-stamp "exile the top card, you may play it" primitive —
  `impulsePlayableBy`, `impulseTurn`, and a move to the controller's exile.
  Used by Inti's `surge` (discard-triggered), Laelia's `charge` (attack), and
  reused inline by Ragavan/Robber. A coupled `+1/+1` (Laelia) is just an extra
  sibling `modifyEntityCounter` in the same trigger return.
- **`stampGrantedCast(cardId, cost, turn)`** (mtg/utils.ts): the third sibling
  of `impulseExile` / `stampDeferredCast` — the this-turn granted-cast trio
  (`grantedCastCost`, `grantedCastMethod='granted'`, `grantedCastTurn`). "You
  may cast this (from graveyard / exile / a discard) this turn." Emry (cost =
  printed, "still pay its costs"), Malcolm's chorus, Etali and Shelldock Isle
  (free — they append their own `impulsePlayableBy` after). Unlike
  `stampDeferredCast` it is single-turn (no `grantedCastPersistent`).
- **Random impulse from your own graveyard** (`IMPULSE_RANDOM_GRAVEYARD`, Tersa
  Lightshatter): a `generateRandom({spec:{mode:'int',min:0,max:gy.length-1},
  then:{type:'IMPULSE_RANDOM_GRAVEYARD', payload:{playerId}}})` — the internal
  action reads the injected `_random`, picks `gy[_random % gy.length]`, and
  applies the impulse stamps + move to exile. The `int` roll keeps the pick
  deterministic under seed+nonce (goldens/MCTS-safe).
- **Prepare — a battlefield permanent as a spell source** (MH3 Emeritus cycle +
  Skycoach Conductor; reference for "cast a copy from a template with no card in
  any zone"): a card def carries `spellFace` (an ordinary instant/sorcery def
  minus its id) which `liftSpellFaces` (index.ts) hoists to a standalone
  `<cardId>_spell` template — so the spell's cardType supplies validateCast /
  resolveSpell for free (shares the ability/choice namespace; throws on
  collision). A `prepared` instance counter flags the source (`entersPrepared`
  def flag → stamped in enterBattlefield; or set from a trigger for conditional
  prepare). **CAST_PREPARED_SPELL** (payload `{sourceId, targets}`) mints a token
  COPY of the lifted spell onto the stack (via `mintSpellCopiesOnStack` with a
  synthetic original) with controller+targets, clears `prepared`, pays the
  face's own mana, and bumps the cast counters; the copy resolves through
  RESOLVE_TOP_OF_STACK and — being a token off the battlefield — ceases to exist
  (the index.ts token-cleanup SBA). It emits the **SPELL_CAST** event (below), so
  the copy fires "whenever you cast a spell" triggers (prowess) exactly like a
  hand cast. The four faces are ordinary spell hooks (Swords/Ancestral/Regrowth/
  blink); All Aboard's blink reuses Ephemerate's `moveEntity→exile` +
  `enterBattlefield`.
- **SPELL_CAST — "a spell was cast" (CR 601), distinct from the CAST_SPELL
  action** (the CARD_DRAWN/DRAW_CARD precedent, applied to casting): CAST_SPELL
  is one way to *initiate* a cast — a card played from a zone (hand/exile/
  graveyard, covering flashback/madness/impulse/adventure window casts, which
  all route through it). The semantic event that "whenever you cast a
  (noncreature/artifact) spell" triggers — prowess, artifact-cast, surveil,
  magecraft-shaped — watch is **SPELL_CAST**, emitted by CAST_SPELL *and*
  CAST_PREPARED_SPELL with the `{playerId, cardId, targets}` those watchers read.
  This is the "playing a card vs casting a spell" split: PLAY_LAND plays a
  (non-spell) card and emits nothing; every real cast emits SPELL_CAST; storm/
  replicate COPIES are put on the stack (not cast) and deliberately don't. Any
  future non-CAST_SPELL cast path (Isochron-style "cast a copy", "cast the top
  card") emits the same one event instead of re-teaching every cast-watcher.
- **Cast-from-exile-later: warp / plot / foretell** (the deferred-cast family):
  one shared back-end — **`stampDeferredCast(cardId, cost, fromTurn)`** — puts a
  PERSISTENT grant on a card in exile: `grantedCastCost` = the recast cost,
  `grantedCastMethod` = `'granted'`, `grantedCastPersistent` = true,
  `grantedCastTurn` = the earliest castable turn (exile turn + 1). The one shared
  change was teaching `grantedCastActive` to read `grantedCastPersistent`: a
  persistent grant treats `grantedCastTurn` as a FLOOR (`turnNumber >= grantTurn`)
  instead of the exact-turn match a one-shot window (madness/rebound/Snapcaster)
  uses. Everything downstream already existed — `locateCastableCard`'s exile
  branch honors the `granted` method, and `computeCastCost`'s `granted` path reads
  `grantedCastCost`. The three FRONT-ends differ only in how the card reaches
  exile: **warp** (`warpKit` + an `alternateCosts.warp` entry) casts cheap from
  hand, enters, and is exiled at the next end step by a dash-shaped one-shot
  `END_STEP_BEGAN` row that stamps the printed-cost grant; **plot** (`PLOT_CARD`,
  a sorcery-speed special action) pays the plot cost and exiles from hand with a
  FREE (`''`) grant; **foretell** (`FORETELL_CARD`, a your-turn special action)
  pays {2} and exiles with the foretell-cost grant. The recast's timing is the
  card's OWN type (plot's sorcery, foretell'd instant, warp'd creature) — no
  extra flag. "Cast from exile" riders (Delayed Blast Fireball's 2→5) read the
  cast-time `fromZone === 'exile'` stamp. **Foretell is FACE DOWN** via the
  per-entity visibility override (below): `FORETELL_CARD` stamps
  `setEntityVisibility('owner')` while the card is still in the hidden hand (so
  the follow-on move leaks no identity), keeps it in ordinary exile, and defines
  a `redactDelta` hook that blanks the `cardId` in the opponent's delta (the
  action is public, the card named is not); `CAST_SPELL` clears the override as
  the spell goes public on the stack.
- **Granted player-level mana ability** (Channel): a mana ability that belongs to
  the PLAYER, not a permanent, so it can't ride `ACTIVATE_MANA_ABILITY` (keyed to
  a battlefield source). Modeled as its own special action `CHANNEL_MANA` gated on
  a player-anchored `permission` row (`key: 'channel'`, `targetId: caster`,
  `counters: { untilEndOfTurn: true }`) that the sorcery's `resolveEffect`
  registers — `alwaysLiveAnchors` keeps it alive as Channel heads to the graveyard,
  and the cleanup sweep expires it by the untilEndOfTurn stamp (the Yawgmoth's Will
  permission-row shape). The action mirrors `ACTIVATE_MANA_ABILITY`'s timing
  carve-out (legal under priority OR mid-resolution for a chooser owing a payment —
  both are "any time you could activate a mana ability"), pays 1 life (life ≥ 1;
  paying at 1 → 0 is legal and loses to SBA), appends `C` to `floating_mana`, and
  resets `consecutive_passes`. Repeatable while life lasts.
- **Per-entity visibility / FACE-DOWN cards** (engine primitive; reference
  clients: MTG foretell, `SET_ENTITY_VISIBILITY`): the reveals store only ever
  PUNCHES SIGHT OPEN (grants a viewer sight past a field default); it cannot
  hide a card BELOW its field's default. For a card that is face down in an
  otherwise-public zone (a foretold card in public exile; a future morph on the
  public battlefield) an entity carries its own `visibility?: EntityVisibility`
  — the EXPLICIT LIST of player ids who may see it (`[ownerId]` = face down to
  its owner, `[]` = no one, `state.players` = everyone; PURE DATA so it rides
  serialized state), written by the `SET_ENTITY_VISIBILITY` engine action.
  (Named owner/all/none shortcuts, if wanted, are DSL sugar over these arrays,
  not an engine concept.) In `playerView`/`playerDelta` an entity's own override
  REPLACES its field default (reveals still compose on top), so an opponent sees
  a count-preserving stub while the owner sees the card. Set the override BEFORE
  the move that carries the card into the public zone (while it is still hidden),
  or the delta leaks its id at the destination. This is the ONLY faithful
  mechanism for battlefield face-down (a separate `_facedown` field can't hold a
  creature that attacks); it also fixes **Memory Jar** and **Shelldock Isle**,
  whose `concealEntity` "face down" was a silent no-op (conceal only retracts a
  reveal — it can't hide below a public default). A SECRET root action that names
  a hidden entity (foretell) additionally needs a `redactDelta` hook — root DSL
  actions are public announcements by default. (OPEN: field visibility is still
  a fixed DSL-definition function, not mutable state like entities now have —
  revisit if a whole zone must become secret mid-game; see mtg-stack-plan.)
- **Presentation-layer visibility / PUBLIC face-down permanents** (engine
  primitive: `EntityLayer` + `GameDefinition.presentationLayers`; reference
  client: MTG manifest dread / Abhorrent Oculus): the per-entity `visibility`
  override above is BINARY (whole entity → full or `HIDDEN_STUB`), which can't
  express a card that is PUBLIC-as-one-thing but SECRET-as-another — a face-down
  2/2 on the open battlefield whose real identity only its controller may
  recover. For that, an entity carries ordered PRESENTATION LAYERS: the DSL's
  `presentationLayers(state, entity)` hook returns `EntityLayer[]` (each
  `{ tag, visibility?, snapshot }`) for entities that display as something other
  than their raw identity, or `undefined` for everything else (→ projected
  exactly as before — the hook is purely additive, golden-neutral). `playerView`
  ships the `tag:'active'` layer's snapshot as the entity's top-level identity to
  EVERY viewer identically (the resolved gameplay outcome is viewer-independent)
  and includes hidden layers only where their `visibility` admits the viewer —
  so a non-owner receives the public shell alone and the base identity rides only
  to the controller. LEAK-SAFETY is structural: the projected entity is BUILT
  FRESH from `id`+`counters`+the active snapshot, so the raw entity's spread def
  fields (real `entityId`/`name`/`types`/`art`) never pass through; the real
  identity lives in `entityId` (redacted here) and is NEVER stashed in `counters`
  (which ride unredacted). Snapshots are ALREADY-RESOLVED data (live P/T so a
  pumped face-down reads 3/3) — the engine ships them opaquely and runs no
  game-specific math; "face down = a 2/2 colorless creature" is DSL knowledge
  (the `faceDown` counter short-circuits the MTG characteristic fns before the
  modifier fold, and `manifestFaceDown`/`TURN_FACE_UP` set/clear it). Extensible:
  "becomes X" / Imprisoned / DFC transform compose as more layers. `playerDelta`
  is unaffected — manifest moves the card via `moveEntity` (opaque instance id,
  no identity in the payload), never a full-entity `PLACE_ENTITY`.
- **No +1/+1-counter-added event exists** — Emperor of Bones' "whenever counters
  are put on this → reanimate" is COUPLED to its Adapt ability (the only counter
  source in the pool) rather than a general counter trigger. If proliferate or
  another counter source is ever added, this needs a real COUNTER_ADDED event.
- **Graveyard-activated abilities** (`activateFromGraveyard`, +
  `exileSourceFromGraveyard`): ACTIVATE_ABILITY's guard now accepts a GRAVEYARD
  source when the ability opts in (`inline.activateFromGraveyard`); everything
  else still requires the battlefield (goldens unchanged). The self-exile cost
  is paid at activation like sacrifice/return costs. Clients: **unearth**
  (Phyrexian Dragon Engine — the ability's resolution returns the card via
  enterBattlefield + a `dashing`-style haste modifier + an end-step self-exile
  row; entering-from-graveyard is caught by the `fromField` provenance),
  **eternalize** (Fanatic of Rhonas — exile-self cost mints a modified token
  copy via mintCreatureTokens overrides), and a plain token ability (Seasoned
  Pyromancer). Eternalize/unearth reuse the existing `sorceryOnly` timing.
- **Power-gated block restriction** (`cantBeBlockedByPowerLE`, Questing Beast):
  a def-data number checked per-block in DECLARE_BLOCKERS beside the flying/
  shadow/menace checks (`calculatePower(state, blocker) <= n` → illegal). The
  companion combat-damage rider (also burn a planeswalker the damaged opponent
  controls) is a DAMAGE_DEALT-combat trigger → target choice → DAMAGE_TARGET,
  gated to fire only when that opponent actually controls a planeswalker.
- **Impulse from an OPPONENT's zone** (Ragavan, Robber of the Rich): the
  standard impulse stamp (`impulsePlayableBy` = MY id, `impulseTurn` =
  turnNumber, move to MY exile) works cross-owner — the card is owned by the
  opponent but `impulsePlayableBy` overrides ownership in impulsePlayableCard.
  Ragavan reads it off DAMAGE_DEALT (combat, targetId a player); Robber off
  DECLARE_ATTACKERS with a hand-count gate. Reuse the Death-Greeter dash shape
  (alternateCosts + `dashed`/`dash_return`/`dashing`) verbatim for Ragavan.
- **Until-EOT self buff from a trigger** (Ursine Monstrosity): a COMBAT_BEGAN
  trigger `registerModifier`s a self-targeted modifier whose def is
  `untilEndOfTurn: true` (cleanup sweep retires it); its calculatePower reads
  the controller's graveyard card-type count LIVE, so "+1/+1 for each card
  type until end of turn" re-evaluates as the yard changes.
- **Play lands from graveyard** (`canPlayLandsFromGraveyard`): a static def
  flag `playLandsFromGraveyard` battlefield-scanned in PLAY_LAND's card lookup
  + enumerate — distinct from Yawgmoth's Will's blanket `cast_from_graveyard`
  permission row (which grants ANY card this turn). The land-type guard still
  fires, so the flag only ever opens lands. Clients: Icetill Explorer, Mole Man.

### Wave 10 Combat & tempo (MTG)

- **Ninjutsu** (`ninjutsu: { cost }` card field + the `NINJUTSU` action): the
  first activated ability that works from HAND (ACTIVATE_ABILITY is
  battlefield-gated), so it's its own action. Window: the declare-blockers step
  AFTER blocks are declared (no pending choice, empty stack) while the active
  player holds priority. Cost = mana + return an UNBLOCKED attacker you control
  to hand; effect = enterBattlefield the ninja tapped+attacking, inheriting the
  returned attacker's `attackTarget` (the muster re-stamp: enterBattlefield
  resets attacking/tapped, then we set them, latest write wins). Enumerated as
  singles (one offer per unblocked attacker). Clients: Fallen Shinobi, Kaito.
- **Impulse-exile an opponent's cards to play free** (Fallen Shinobi's heist):
  the Ragavan `pilfer` shape (combat DAMAGE_DEALT to a player) exiles the
  defender's top N to the CONTROLLER's exile with `impulsePlayableBy` (lands
  playable / enumerated) PLUS `grantedCastCost: '0'` + `grantedCastTurn`
  (spells cast free via the `granted` method — Dauthi Voidwalker's stamp).
  Both single-turn.
- **Haste-rider mana** (`hasteRider` mana-ability flag + `floating_mana_haste`
  pool): UNGATED mana (pays any spell — only CAST_SPELL spends it, like the
  restricted pools) that stamps `gainsHaste` on a creature spell it pays for;
  enterBattlefield then grants an until-EOT `arena_haste` modifier anchored to
  the CREATURE (survives the source leaving, swept at cleanup). Threaded through
  the five familiar pool sites (planManaPayment feasibility under a new
  `forSpell` opt, the CAST executor's payPools ordered before general,
  emptyManaPools, the ADD routing). Also: `exertSource` mana-ability flag = a
  stun counter models exert; and a fixed self-payment bug — a tapping
  mana-ability's own source is now excluded from its own manaCost plan
  (`excludeSourceId`). Client: Arena of Glory.
- **Extra combat phase** (`extra_combats` per-player counter): combat_end's
  `next` reroutes back to combat_start while positive (the PhaseDefinition.next
  routing hook, backward this time). The debit is tied to the REROUTE, not to
  combat entry: combat_end.onExit latches a global `combat_reentry` flag when it
  is about to reroute (extra_combats still positive after onExit), and
  combat_start debits one — and clears the latch — only when that flag is set.
  So the FIRST combat of the turn NEVER debits: an extra combat GRANTED before
  combat (an Aggravated-Assault-style main-phase grant) survives its first
  combat and is honored, instead of being eaten at entry. A grant made DURING
  combat (Fear of Missing Out's first-attack trigger) is unaffected — it fires
  after the first combat's entry, so the debit still lands on the re-entry.
  untap defensively resets both counters. Set by a resolved ability so the
  single-target fizzle rule can drop it. Client: Fear of Missing Out (delirium
  first-attack → untap target + extra combat, in ONE stack ability).
- **Conditional becomes-a-creature CDA** (Kaito): a self-static (`aura: true`)
  whose `matchTarget` gates the WHOLE bundle (modifyTypes/modifySubtypes/
  calculatePower/calculateToughness/grantKeywords) on a live condition — "your
  turn + loyalty ≥ 1". Off → a plain planeswalker; on → a 3/4 Ninja with
  hexproof. Celestial Colonnade's animation body, but conditional instead of
  until-EOT, and gating a *keyword* (grantKeywords is a static array — only
  matchTarget can make it conditional). matchTarget reads no live types (the
  Krang rule). Contrast delirium-as-a-static (conditional buff on an existing
  creature) — this one conditionally *creates* the creature. Same aura-on-self
  matchTarget shape gates a conditional BUFF on an existing creature:
  **Carnage Interpreter** (+2/+2 & menace while its controller has ≤1 card in
  hand — matchTarget reads hand size, so the +2/+2 and the keyword toggle
  together). Its ETB (discard your hand, then investigate 4) reuses the existing
  Clue mint (`mintCreatureTokens(state, 'clue_token', …, 4)`); hybrid pips
  `(BR)` in the cost string, colors auto-derived.
- **`life_lost_this_turn`** (per-player tracker): bumped once at the
  health-decrease chokepoint (index.ts replaceAction) for every point of life a
  player loses (damage IS life loss, CR 118.2/119.3), reset at untap — the
  loss-side peer of `life_gained_this_turn` (gainLife). One `MODIFY_COUNTER`
  synthesis per health loss, like BECAME_TAPPED; lands on golden life losses.
  Client: Kaito's 0 ("draw per opponent who lost life this turn").
  **Journal shape warning**: every negative health add appears in the delta
  TWICE — the intercepted original (no marker) and the applied re-emission
  (`ll: true`). Only the marked twin changes health. A trigger/consumer that
  watches RAW health `MODIFY_COUNTER`s must filter on `ll === true` or it
  double-counts every point of damage; prefer triggering on semantic events or
  the tracker counter instead (every existing consumer does). Guarded by the
  LIFE-PROVENANCE conservation law (mtg-enumeration-soundness.test.ts).

### Rules exactness grab-bag (MTG, deviation pass)

- **Legend rule (CR 704.5j)**: the SBA posts a `legend_rule` system choice —
  the CONTROLLER picks the survivor (no more auto-keep-newest); it must not
  re-post while its choice pends (the SBA re-runs every settle).
- **Shadow (CR 702.28)** is a def keyword with a MUTUAL check in
  DECLARE_BLOCKERS: shadow blocks (and is blocked by) only shadow.
- **Firebending's combat-persistent mana**: `floating_mana_combat` is a
  per-letter FLOOR retained by `emptyManaPools` at step boundaries inside
  combat (spending shrinks it); combat over → both pools empty.
- **No maximum hand size** (Tamiyo's emblem) = a permanent player-anchored
  `no_max_hand` permission row honored by the cleanup discard check.
- **Turn-based declarations as pending choices** (MTG, CR 508/509): declaring
  attackers and blockers are TURN-BASED actions, NOT priority actions — so each
  combat step posts its declaration as a pending choice in `onEnter`
  (`postChoice(state, 'declare_attackers'/'declare_blockers', chooser, …)`,
  `mtg/phases.ts`), the way `combat_damage` already posts `assign_combat_damage`.
  The choice freezes the game (totality law); the chooser answers via
  `SUBMIT_CHOICE` independent of the priority counter, THEN the normal priority
  round runs. `declare_attackers`'s chooser is the active player;
  `declare_blockers`'s is the defender — so the active player naturally holds
  priority first in the blockers step (no more hand-rolled defender-priority
  override). `DECLARE_ATTACKERS`/`DECLARE_BLOCKERS` remain **internal-only**
  actions (guard `internalOnly`) emitted by the choice's `resolveChoice`, so all
  "whenever ~ attacks" triggers (`on:'DECLARE_ATTACKERS'`) and the execute
  bookkeeping survive; validation moved to the choice's `validateAnswer`.
  Empty attack (`{attackerIds:[]}`) → `combat_attackers.next` routes straight to
  `combat_end` (CR 508.8 skip), bypassing the blockers + damage steps. Drivers
  (session bots, golden sim, tests) answer these choices exactly like any other;
  they no longer dispatch `DECLARE_*` directly.
- **No priority during untap (CR 502.4)**: every priority-gated MTG guard
  (`CAST_SPELL` / `ACTIVATE_ABILITY` / `ACTIVATE_MANA_ABILITY` / `EXCHANGE_PRIORITY`)
  rejects unless `priority === pid`. Steps that grant priority set that counter
  via `manaStep.onEnter` (→ `priorityPhase.onEnter`, `priority = active`); untap
  is the ONE step that doesn't, so it must PARK `priority` to `null` in its
  `onEnter` (`mtg/phases.ts`) — the literal "no player holds priority" encoding —
  or the counter stays STALE from last turn's `end` step (the now-non-active
  player) and lets them act during the opponent's untap. Rule of thumb: any
  no-priority step (turn-based-action windows aside, which freeze via a pending
  choice) must either park the priority counter or sit behind a freeze; leaving a
  live stale value is a latent illegal-action window. The opponent's DRAW step is
  NOT such a window — it's a real priority step (a `manaStep`), so instant-speed
  actions there are legal.
- Combat attacker/blocker marks clear on combat_end's **onExit** (CR 511.3
  "as the step ends") — end-of-combat effects still see attackers.
- Timetwister does NOT shuffle itself in — that IS the real rule (it is on
  the stack while resolving; Gatherer 2004-10-04). The old "documented
  divergence" note claimed the opposite.

### The stack & priority resolution loop (MTG + Grand Archive)

The load-bearing structure §8 of the spec describes, consolidated here. The
SHARED spine is THREE factories in shared.ts: `createPriorityPhase`
(passes-reset + priority-to-active-player onEnter, stack-empty shouldAdvance),
`createPriorityAction` (the plain pass/rotate `EXCHANGE_PRIORITY`), and
`createStackPriorityAction` — the STACK-AWARE `EXCHANGE_PRIORITY` that wraps
`createPriorityAction` with the resolution loop (all-pass over a non-empty
stack ⇒ reset passes + priority-to-active + enqueue the game's resolve-top
action; else fall through to the plain pass/rotate). Both games ride the same
factory: it takes the stack field name (`'stack'`), the exact resolve-top
action shape (MTG `{type:'RESOLVE_TOP_OF_STACK', payload:{}}`, GA
`{type:'RESOLVE_TOP_OF_STACK'}`), an optional guard prefix (default
`haltedError`), and an optional no-priority message (GA overrides the wording to
"Opportunity"). MTG binds it via `stackPriorityAction` (mtg/utils.ts), spread
into `EXCHANGE_PRIORITY` with MTG's enumerate (mtg/actions.ts); GA spreads it in
`grand-archive/stack.ts` with GA's guard-filtered enumerate. Each game keeps its
own `RESOLVE_TOP_OF_STACK` (mtg/actions.ts, grand-archive/stack.ts), its
`shouldAdvance` (MTG's `manaStep` mixin = priority + `emptyManaPools` + the
stack-empty gate; GA's `stackShouldAdvance`), and the `consecutive_passes`
counter. (Promoted 2026-07-09: GA had hand-rolled the identical resolution loop
before the factory existed.)

- **THE INVARIANT**: EVERY action that does something resets
  `consecutive_passes` to 0 (~15 sites — casts, activations, mana, special
  actions, and `createSubmitChoiceAction` when the game opts in) so a fresh
  priority round follows any game action (CR 116.4). That reset is what creates
  response windows; a bug here is a missing window.
- **All-pass over a NON-EMPTY stack ⇒ resolve top**: `EXCHANGE_PRIORITY` resets
  the passes, returns priority to the active player, and enqueues
  `RESOLVE_TOP_OF_STACK` — LIFO pop → re-validate the persisted targets →
  resolve, or fizzle to the graveyard if all targets are now illegal (CR
  608.2b).
- **All-pass over an EMPTY stack ⇒ the phase advances** (`manaStep.shouldAdvance`
  gates on `stack.length === 0`, CR 500.2) — stated in the phase rule, not
  implied by pass choreography.
- Stack objects are ordinary ENTITIES on an ordered global field, carrying the
  decision that was front-loaded at cast as persisted `counters` (`controller`,
  `targets`, `method`, `stackDestination`) — the essence of the stack: a spell
  resolves later, in a different state, possibly never. See spec §8.

### Combat damage assignment & the two-step first-strike model (MTG)

`assignCombatDamage` (mtg/utils.ts — note: defined in utils, not index) is the
per-step damage authority, over phases `combat_damage_first` / `combat_damage`
(mtg/phases.ts) driven by the `first_strike_combat` latch counter and the
`assign_combat_damage` division choice. Helpers: `dealsInStep`,
`anyFirstStrikers`, `attackersNeedingDivision`, `lethalRemaining`.

- **The first-strike step EXISTS only when `anyFirstStrikers` at entry** (CR
  510.5) — otherwise it advances instantly, deliberately without a priority
  round (an extra window every combat would be a rules deviation). If it enters
  and every striker then dies mid-step, the step is LATCHED alive so the regular
  step still runs for the survivors.
- **One simultaneous batch per step**: each step emits ALL its damage as a
  single batch, so the death SBA sweeps only AFTER every point has landed —
  which is what makes mutual combat kills and gang-block trades correct.
- **Division deferral**: `attackersNeedingDivision` (an attacker with 2+
  surviving blockers, or a blocked trampler) posts the `assign_combat_damage`
  choice to the attacking player and DEFERS the whole combat-damage batch into
  the continuation — the blockers' return damage must not land before the
  attacker divides, so a gang-blocked attacker still kills its chosen blocker
  while dying to the pile (spec §9's SIMULTANEITY-preserving choice).
- **`lethalRemaining`** enforces trample lethal-assignment (marked damage
  counts toward lethal, CR 702.19e) and treats deathtouch as lethal = 1.

### `emptyManaPools` — the CR 500.4 chokepoint (MTG)

`emptyManaPools` (mtg/utils.ts) is the single mana-emptying chokepoint, called
from EVERY phase's `onExit` (NOT on entry — a step's mana is spendable right up
to the moment it ends). It empties `floating_mana` and every restricted pool
(creature/artifact/legendary/haste). The sole retention is the in-combat
`floating_mana_combat` FLOOR (firebending's combat-persistent mana): spending
shrinks it, but it survives step boundaries until combat is over, when it too
empties.

## 4. Choices

- **Inline+lift**: author card-spawned choices under `choices: {key: …}` on
  the card def; `liftInlineChoices` (both `mtg/index.ts` and
  `grand-archive/index.ts`) hoists each to a `type:'choice'` template with id
  `choiceTemplateId(cardId, key)` and throws on collision — a choice id can
  never shadow a card.
- **Reusable choice templates**: a choice posted by many effects lives once
  and is parameterized via its `counters`. `postPayOrCounter` posts the
  standalone **`pay_or_counter`** choice (the whole counterspell suite — Mana
  Leak, Spell Pierce, Spell Stutter, No More Lies…); its optional `toZone` is
  passed STRAIGHT THROUGH to the unpaid `SPELL_COUNTERED` (No More Lies →
  `'exile'`; default owner's-graveyard), the same generic destination the
  action already honors for Remand (`'hand'`) / Memory Lapse (`'deck'`).
  Kolaghan's Command reuses Liliana's `toss` discard choice for its "target
  player discards" mode.
- System choices are ordinary entities: `mulligan`, `cleanup_discard`,
  `order_triggers`, `assign_combat_damage`, `declare_attackers`,
  `declare_blockers` (the last two: turn-based combat declarations, see §3).

### Where shared ability/choice logic lives — two patterns, not equivalent

Two ways to share behavior across cards. They solve *different* needs; pick by
whether the behavior needs one canonical template or per-card identity.

- **Pattern A — a top-level `types:['choice']` (or mint-only ability) entry in
  the cards map** (`mulligan`, `cleanup_discard`, `order_triggers`,
  `ward_ransom`, `pay_or_counter`, `dig_bin`, `cascade`). ONE canonical template with a
  fixed id; the resolver finds it by the pending-choice / stack object's
  `entityId`, and all per-invocation state rides that object's `counters`. Use
  when many cards funnel into a single shared resolution that belongs to no
  one card and carries no source-permanent identity. A poster helper
  (`postPayOrCounter`, `postLibrarySearch`) is just a thin convenience that
  posts the template with the right counters — NOT a second pattern.
- **Pattern B — a utility factory function** (`prowessKit`,
  `jailerEntryTrigger`/`jailAbility`/`jailerReleaseTrigger`, `landfallTrigger`,
  `handJailEntryTrigger`/`handJailPickChoice`/`handJailReleaseTrigger`)
  that RETURNS declaration fragments (trigger/ability/modifier) spliced into an
  individual card's def and minted PER-CARD via `abilityTemplateId(self.
  entityId, key)`. Use when the behavior is bound to a specific permanent —
  references `self`, buffs itself, releases when *this* source leaves — so each
  card needs its own template carrying its own source identity, even though the
  code is shared.
  - **Jail family (exile-until-this-leaves).** Two zone-pair variants share the
    `jailedBy` counter (set to the source *instance* id, so a release only ever
    matches — and returns — the cards IT jailed). Battlefield jail
    (`jailerEntryTrigger`/`jailAbility`/`jailerReleaseTrigger`: Leyline Binding,
    Portable Hole, Palace Jailer) exiles a permanent and returns it to the
    battlefield. Hand jail (`handJail*`: Tidehollow Sculler, Deep-Cavern Bat)
    exiles a nonland card from the opponent's hand and returns it to HAND. The
    hand-jail ETB posts the pick choice UNCONDITIONALLY (Duress precedent) and
    handles the TOTALITY LAW in `validateAnswer` — decline (`{card:null}`) is
    legal exactly when no nonland qualifies, or always when the effect is
    optional (`handJailPickChoice(cardId, optional)`); "target opponent"
    auto-resolves the sole opponent (2-player, Grief precedent).
- **The rule**: canonical-template-keyed-by-fixed-id → A; per-card-template-
  carrying-source-identity → B. They are not interchangeable, so don't try to
  collapse them. Near-duplicates *within* a pattern can still be worth merging
  — but only when they truly coincide. `ward_ransom` and `pay_or_counter` are
  DELIBERATELY kept separate: ward counters spells AND abilities (the latter
  via `removeEntity`, not `SPELL_COUNTERED`) and pays to a different chooser;
  revisit only if a card needs pay-or-counter over both spells and abilities.

### The interaction-shape vocabulary (the seat contract's answer grammar)

Every `type:'choice'` template DECLARES its `answerShape` from a **closed
protocol vocabulary** (`@cardinal/protocol` `InteractionShape`, versioned
`INTERACTION_SHAPES_VERSION`). The point is one CLIENT WIDGET PER SHAPE — a
`pick-n` widget, an `order` widget, a `division` widget — instead of a bespoke
renderer per card; a new card whose choice reuses an existing shape needs zero
client work. Reference: `protocol/src/interaction-shapes.ts` (the union +
`answerKeysOf`), and the engine-side successor to the client's draft family table
(`client/src/games/mtg/choiceFamilies.ts`).

- **The kinds.** `enumerable` (the MARKER: a small answer space the server lists
  via `enumerateAnswers` + the `validateAnswer` guard — the client renders the
  offered options generically; the default for the majority of choices) vs. the
  COMPOSABLE kinds the client builds: `confirm-decline` (yes/no), `targeted`
  (pick an entity/player), `find` (v2 — search a REVEALED zone for one card or
  fail to find; the answer key is 'cardId' BY RESERVATION, enforced by
  `answer-key-distinctness-lint.test.ts`, and `searchAnswerHooks` stamps the
  shape on every search template so clients key their search-pool widget on the
  DECLARATION, never on the raw answer key), `mode-select` (one of N labeled
  modes), `scalar` (an
  integer in a range), `pick-n` (a subset, `ordered` when click-order matters),
  `order` (arrange a whole list), `partition` (each item → one of named bins),
  `division` (divide a total among targets), `compose-declaration` (a bespoke
  multi-field declaration — combat, mulligan), `name` (name a card), `palette`
  (pick mana symbols). A composable shape may also set `enumerable:true` (the
  best case: the server ALSO lists real-shaped answers — `declare_attackers`,
  `mulligan`, GA `glimpse`/`intercept`). Fields are minimal — the answer key(s)
  a client writes under (`key`/`answerKeys`/`bins`), plus `min`/`max`/`total`/
  `symbols` where the kind needs them. **Presentation is NEVER declared** —
  clients derive layout from shape + candidate zones (an advisory `presentation`
  hint exists but is unused).

- **Where declarations live.** Curated composable shapes sit in a central table
  per DSL (`mtg/answerShapes.ts` `MTG_ANSWER_SHAPES`,
  `grand-archive/answerShapes.ts` `GA_ANSWER_SHAPES`; HS declares its one
  `mulligan` inline). `stampAnswerShapes` runs at module init AFTER the lifts and
  the generic-enumerate stamp: a listed template gets its curated shape, an
  inline-authored `answerShape` is respected, and every other choice template
  defaults to `{kind:'enumerable'}`. The declaration is **inert engine data** —
  it rides DSL templates, never state, so it changes no behavior and goldens stay
  byte-identical (the engine ships shapes opaquely; only clients + conformance
  read them). Enumerated ACTIONS (non-choice offers like `CAST_SPELL`/combat
  singles) are OUT of scope for `answerShape` this pass — the client's
  claims-registry covers those.

- **THE DECLARATION RULE for new cards.** A new `choice` template MUST carry a
  shape — add it to the DSL's `*_ANSWER_SHAPES` table (or author `answerShape`
  inline), or accept the `enumerable` default if the server enumerates its
  answers. Forgetting fails the **TOTALITY** conformance test
  (`src/tests/interaction-shapes.conformance.test.ts`), which names the
  undeclared templates. A second **HONESTY** test proves declarations don't lie:
  every shape is structurally well-formed, and any `enumerable:true` composable
  template a seat-blind fuzz campaign exercises must produce answers consistent
  with its declared shape (client-COMPOSED shapes are honesty-checked by the
  client's own `e2e/choice-coverage.test.ts`). The generated
  `reports/shape-registry.md` (`scripts/shape-registry.mjs`) lists every
  template → shape → posting card → fuzz frequency.

## 5. Damage, death, and lifetime

- **"Another target" clauses**: `validateTargets` takes an optional 4th param
  `self: { id, sourceId? }` identifying the acting object (spell instance /
  activating permanent) — Manifold Key's "untap another target artifact" is
  the reference client. All three call sites (CAST guard, ACTIVATE guard,
  resolution fizzle check) pass it; existing hooks ignore it.
- **Miracle** (`miracle: true` + an `alternateCosts.miracle` with `cost:
  {mana}`): DRAW_CARD stamps `miracleWindow = turnNumber` on (and reveals) the
  FIRST card drawn each turn IF its def has `miracle` (gated — non-miracle
  draws add no delta); the alternate cost's `available` gate checks the stamp.
  The window is turn-long (a simplification of "immediately when drawn") —
  enough for sorcery-speed miracles cast in the main phase.
- **Keyword counters** (CR 122.3, Metamorphosis Fanatic's lifelink counter):
  `hasKeyword` treats a truthy `<keyword>Counter` instance counter as the
  keyword, folded into the printed baseline (so "loses all abilities" strips
  it). One general mechanism for lifelink/indestructible/etc. counters.
- **Persist / undying** (Woodfall Primus): a `handleDeath` hook (invoked by
  CREATURE_DIED with pre-move last-known state) that `enterBattlefield`s the
  SAME instance back under its owner's control + adds a counter (persist:
  `plus1: -1`, i.e. a −1/−1). Gate on the counter it died with (`plus1 >= 0` =
  "no −1/−1 counter") so it returns at most once. The return is a new object
  entering, so its own ETB triggers CORRECTLY re-fire (Woodfall re-destroys).
- **Granted "when THIS leaves/dies" trigger** (Badgermole Cub's earthbend
  return): a trigger bound to an instance (`sourceInstanceId` = the permanent)
  fires posthumously via **`looksBack: true`** — `collectTriggerFirings` grants
  such a trigger ONE pass after its source has left a live zone (`self` = the
  permanent, located in its new zone), and `sweepEffects` removes it in the same
  settle, so it is naturally one-shot. This is how a GRANTED "when it dies or is
  exiled, do X" works (earthbend `addTrigger`s an `earthbend_return` row onto the
  animated land): key `on: 'LEFT_BATTLEFIELD'`, filter `action.payload.toField ∈
  {graveyard, exile}` to exclude bounce, and `enterBattlefield(self)` to bring it
  back. Contrast: a trigger that must outlive its host AND fire many times needs
  a persistent host (player-anchored via `alwaysLiveAnchors`, monarch-style) with
  the watched id in the row's metadata — heavier, only when `looksBack`'s single
  posthumous shot isn't enough.
- **Unconditional self-only rules as def data** (the B4 rule in practice):
  `entersTapped`, `skipsUntap` (monoliths — read by the untap phase),
  `isToken`. Conditional/granted variants of the same rules are
  `kind: 'replacement'` effects.
- **Battlefield-entry chokepoint (MTG)**: `enterBattlefield` (mtg/utils.ts) —
  every entry path (permanent-spell resolution, PLAY_LAND, token minting,
  future reanimation/blink) composes through it: counter init, latch resets,
  printed-ability registration, `entersTapped` def data, the move. New entry
  paths MUST route through it or entry-modification effects silently miss.
  (Attached-token minting is the documented exception.)

- **Request/event split**: `DAMAGE_TARGET` is the interceptable *request*
  (replacements act here); `DAMAGE_DEALT` is the settled *event* (triggers key
  on it). Damage absorbed by a replacement never produces the event. Shared
  builder: `createDamageActions`.
- **Last-known-info death**: HS `handleDeath` computes death consequences
  against the pre-move state; `looksBack` triggers (MTG Blood Artist, Doomed
  Traveler) see the world as it was when the event happened.
- **Attachment lifetime**: auras/roles via `attachedTo` + `aura` modifiers +
  detach-death SBA (MTG Monster Role, Shore Up).
- **Until-end-of-turn**: `untilEndOfTurn` effect expiry + cleanup sweep.
- **Delayed triggers**: a dormant printed trigger stamped with a target turn
  number (MTG Jaya −2 ambush).
- **Impulse permissions**: exile + "may play until end of turn" permission
  (MTG Emberheart Challenger, Jaya −1) — the cast-from-elsewhere seed the
  cube work generalizes.
- **Emblems**: untargetable battlefield pseudo-entities (Jaya emblem).

## 6. Setup & decks

Decks are a DSL concept, not an engine one. `createGameState` calls
`dsl.setup.onSetup(skeleton, setupConfig)` directly; hydration via
`hydrateDecks` (deterministic ids `<pid>_<deck>_card_<n>` — goldens depend on
the scheme); setup is an UNLOGGED pure transform. Legality is opt-in at the
host boundary (`validateDecks: true`); `validateSingleDeck` is the shared
size/copy checker. See CLAUDE.md "Match sessions" for the full contract.

## 7. Structural conventions

- **dsl-ref**: DSL modules never import their own `index.ts`; use
  `dsl-ref.ts` (`getXDsl()`, bound once by index).
- **Typed counter/zone writes (`<game>/writes.ts`)**: DSL code writes counters
  and moves entities through its game's `writes.ts` facade — `modifyCounter`,
  `moveEntity`, `placeEntity` — NEVER the raw engine constructors. The engine's
  constructors accept any `string` id and any value (they can't know a game's
  zones or its counter id→type map); the facade binds `toField`/`counterId` to
  `keyof <Game>Fields`/`keyof <Game>Counters` and — via
  `typedModifyCounter<TCounters>()` (shared.ts) — binds the counter *value* to
  that counter's own scalar type. So a mistyped zone/counter name, or a relative
  `add` of a string into a number counter (or vice versa), is a COMPILE error.
  `typedModifyCounter` unwraps a per-player counter (`Record<playerId, V>`) to
  `V`; `add` on a boolean or player counter is uncallable (`never`). Zero runtime
  cost — the emitted action is byte-identical. The COMPLEMENTARY runtime check
  (same mismatch, caught defensively for dynamically-built actions the types
  can't see) lives in the engine's `MODIFY_COUNTER` reducer. Only shared.ts's own
  game-agnostic helpers (which can't know a concrete counter map) still call the
  raw engine `modifyCounter`.
- **Golden canaries**: deterministic full games lock trajectories; regenerate
  numbers in the same commit as an intended mechanics change.
- **Batched tests**: every new trigger/choice-poster/counter-writer gets a
  two-sources-one-event or one-source-two-events test.
- **Decision log**: `memory/mtg-stack-plan.md`, newest entries near "Still
  open". Major pattern changes get an entry there *and* here.
- **THE STATE LAW — the state altitude ladder (MTG, 2026-07-12; enforced by
  `mtg/src/tests/state-lifecycle-lint.test.ts`)**: shared game state is
  expressed at the highest workable tier: (1) PRESENCE STATICS — def flag +
  chokepoint scan (preventsLifeGain, graveyardLibraryLockdown,
  damagePreventionOff): zero lifecycle, overlap-safe by construction;
  (2) EFFECT ROWS — engine-owned expiry (untilEndOfTurn / isExpired / the
  boundary sweep); (3) GENERIC HISTORY TALLIES — per-turn player counters
  (spells_cast_this_turn…): cards READ or ADD only, the cleanup phase owns
  every reset (record facts about what happened; cards derive conditions
  from facts — Vengevine/Arclight-style conditions need no new state);
  (4) PENDING STATE (pending_creature_entry_counters): additive semantics so
  stacked sources compose per paper, centrally swept, consumption at a named
  chokepoint. Cards NEVER set/clear shared counters outside the documented
  set-safe family (idempotent turn-stamps, terminal results, permanent
  brands). The lint's first run caught life_gained_this_turn accreting
  forever (Ocelot Pride's condition stuck true) — the law is not theoretical.
- **cardKind — derived card-vs-entity classification (MTG, 2026-07-12;
  reference: `mtg/types.ts`)**: `cardKind(def): 'card' | 'token' | 'system'`
  is THE chokepoint for "is this a real card?" — derived from
  `types`/`isToken`, never stored, never re-derived at call sites. Consumers:
  `isDeckableMtgCard`, the oracle-file contract (source tag must cohere with
  kind — replaced the hand-maintained INTERNAL_CONSTRUCTS list),
  `generate-card-oracle.mjs` (replaced name-pattern emblem detection). This
  is a DSL-level concept BY DESIGN: what counts as a "card" is a rules
  question (CR 108.2, 111, 114) that differs per game — the engine fails the
  two-gate test and stays ignorant of it. Companion ratchet: the card.ts
  quarantine pin in `cards-registry.test.ts` (16 named holdouts, may only
  shrink — new cards are JSON or the loader vocabulary grows).
- **JSON card-data layer (MTG, 2026-07-12; reference: `mtg/cardData.ts`,
  pilots `llanowar_elves` / `lightning_bolt` / `ancestral_recall`)**: a card
  may be defined as `cards/<id>/card.json` (+ optional colocated `hooks.ts`)
  instead of `card.ts`; `cards/index.ts` assembles it via
  `loadMtgCard(json, hooks?)` (JSON imported with `with { type: 'json' }` —
  proven under jest ESM, tsc nodenext, and Vite 6). THE LAWS: (1) no code in
  the JSON, ever — no inline-expression escape hatch may be added; function
  fields are satisfied by name-refs into the helper registry
  (`"validateTargets": "targetCreatureOrPlayer"`, or factory form
  `{"$": "damageAnyTarget", "args": [3]}`), and genuinely bespoke logic is a
  `hooks.ts` export; (2) single ownership — a field comes from card.json OR
  hooks.ts, the loader throws on collision; (3) refs resolve at load time or
  throw naming card+field. TS and JSON defs coexist in the registry during
  the incremental migration (`cards-registry.test.ts` enforces exactly one of
  card.ts/card.json per dir). Vocabulary is PER-GAME; only the loader
  mechanics (ref resolution, registry, single-ownership) are candidates for
  `dsls/shared.ts` promotion when a second game grows a data layer.

When new work generalizes a mechanism that an older DSL implements in a more
ad-hoc way, record it here (don't retrofit opportunistically — Grand Archive
in particular has concurrent work as of 2026-07 and goldens lock trajectories;
retrofits are their own deliberate task). Format: what improved → who should
eventually adopt it.

| Improvement | Established by | Retrofit candidates |
| --- | --- | --- |
| Multi-type prototype merge (`types: string[]`) | Cube Wave 0a (engine `getBehaviorByTemplateId`) | HS/GA keep scalar `type` (fine — shorthand path); adopt only if a dual-typed card appears |
| Battlefield/board-entry chokepoint | Cube Wave 0b (`enterBattlefield`, mtg/utils.ts) | HS summon paths (PLAY_CARD minion drop, SUMMON_TOKEN) and GA materialize could each converge on one entry helper — HS's divineShield seeding at two call sites is exactly the divergence risk |
| Rider-as-replacement (no destination logic in SBAs) | Cube Wave 0b (`exile_on_death`) | GA's targeted-damage/prevention riders, if any compute destinations inline |

## Debt ledger: patterns without helpers, and logic in the wrong place

Recorded so the next wave doesn't copy the precedent. These are known and
deliberate, not oversights — but they are DEBT: fix or consolidate before
building more on top of them.

### (a) Recurring card shapes that deserve a shared helper (mostly RESOLVED 2026-07)

Author these through the named helper; the convention IS the spec.

- **Floating-mana production** — RESOLVED (2026-07): mana is produced with
  `addFloatingMana(playerId, pips, poolId?)` (mtg/utils.ts, beside
  `emptyManaPools`), which emits the internal `ADD_FLOATING_MANA` action. Its
  execute appends via a RELATIVE `MODIFY_COUNTER 'add'` (the engine reducer now
  CONCATENATES for string-typed counters) — so two productions computed against
  one snapshot (sibling actions, or two trigger handles in one settle pass) BOTH
  land. This closed the simultaneity footgun (spec §4.1a: cumulative math is a
  relative add, never an absolute `set` from the snapshot pool — the old
  string-append `set` clobbered). `poolId` routes to a restricted / combat pool
  (Firebending → `floating_mana_combat`). New client: NEVER hand-roll
  `set`-of-"pool + pips" — call `addFloatingMana`. Batched proof:
  `add-floating-mana-batched-production.test.ts`. (Note: this inserts one
  ADD_FLOATING_MANA delta entry per production; no golden shifted — none of the
  ~12 producers appear in the golden decklists.)
- **Emblem minting** — RESOLVED (2026-07): `mintEmblem(state, controllerId,
  templateId)` (mtg/utils.ts, beside `mintAttachedToken`) mints the
  command-zone emblem pseudo-entity (id `${templateId}_${controllerId}_${seq}`,
  name read from the template) + `registerPrintedAbilities`. All 8 planeswalker
  ultimates route through it (Chandra/Dack/Jace/Jaya/Kaito/Nissa/Teferi/
  Tezzeret). New client: `mintEmblem`, never a hand-rolled mint+place block.
- **Grant-cast-of-a-chosen-card stamps** — RESOLVED (2026-07, partial): the
  granted-cast trio (`grantedCastCost` / `grantedCastMethod='granted'` /
  `grantedCastTurn`) is now `stampGrantedCast(cardId, cost, turn)` (mtg/utils.ts,
  the third sibling beside `impulseExile` and `stampDeferredCast`). Emry,
  Malcolm, Etali, and Shelldock Isle route through it (Etali/Shelldock append
  their own `impulsePlayableBy` stamp after). Sites with a genuinely different
  stamp set are LEFT (and noted here): Snapcaster (flashback via
  `grantedCastDestination='exile'`, no method), Dauthi / Fallen Shinobi (no
  method, plus `impulseTurn`), Appa / Aang (STANDING permission via
  `impulseTurn: 9999`, no `grantedCastTurn`), Ephemerate (`castWindow`), Fury
  (never declines — keeps its own `pending` for a `division` write). New client
  whose grant is the plain this-turn trio: use `stampGrantedCast`.
- **"Any target" answer validation** — RESOLVED (2026-07): the shared helper
  `anyTargetAnswer(state, t)` (mtg/utils.ts, beside `battlefieldTargetType`)
  is now THE predicate for inline "deal N damage to any target" choices —
  player, or a creature/planeswalker on the battlefield (CR 115.4). The three
  cards that hand-rolled it WRONGLY as `loc.fieldName === 'battlefield'` (which
  accepted any battlefield permanent — a land, an artifact) now route through
  it in BOTH their `validateAnswer` and their resolution-time re-check:
  `minsc_and_boo` (aim_hurl / hurl), `chandra_emblem` (aim / blaze),
  `sensational_she_hulk` (smash / gamma_blast). New client: use
  `anyTargetAnswer` — never a bare `fieldName === 'battlefield'` check.
- **Targeted-trigger decline scans** — RESOLVED (2026-07): the "may"-decline
  path is `declineTriggerTargets(state, abilityTemplate)` (mtg/utils.ts, the
  counterpart beside `stampTriggerTargets`) — scan the stack for the first
  still-`targetsPending` mint of that ability template and `removeEntity` it (the
  would-be ability leaves the stack). Ugin, She-Hulk, Eternal Witness, Loran,
  and Aang's Iceberg route through it. New client whose aim choice can decline:
  `declineTriggerTargets` on the decline arm, `stampTriggerTargets` on the hit.
  (Fury is not a client — its `rampage` choice never declines and needs the
  `pending` id for a `division` write.)
- **The empty-universe-skip-before-`postChoice` totality idiom** — RESOLVED
  (2026-07), named: `postChoiceIfSatisfiable(state, choiceId, chooser, params,
  uniq, satisfiable, orElse?)` (mtg/utils.ts, beside `postChoice`) posts the
  choice ONLY when `satisfiable`, else runs `orElse` (default [] to skip
  entirely — Emperor of Bones' empty-graveyard reap; or a fallback action when
  the "may" still does something — Fear of Missing Out draws on an empty hand).
  Satisfies THE TOTALITY LAW (spec §9) checkably. New poster that can face an
  empty answer universe: compute `satisfiable` and route through this — never
  post a choice that could freeze on an unsatisfiable answer set.

### (b) Known misplacements — card identity leaking into DSL core

The DOMINANT and correct style is declarative behavior FLAGS on the card def
(consulted generically by core). The anti-pattern is a card-specific
`entityId === '<card>'` check wired directly into a DSL core file. The current
offenders (all in `mtg/actions.ts` / `mtg/utils.ts`):

- **Lurrus + Serra Paragon** graveyard-recast latches — RESOLVED (2026-07-09):
  folded into ONE generic `graveyardRecast` behavior flag on the card def
  (`{method, maxManaValue, playLand?, rider?}` — Lurrus `{'dreamden',2}`, Serra
  `{'paragon',3,playLand,rider}`). Core reads it via `availableGraveyardRecast` /
  `availableGraveyardRecasters` / `availableGraveyardLandRecaster` (utils.ts) —
  no entityId. The once-per-turn latch is derived generically as
  `activations_<method>`; the method strings persist so stack counters/deltas
  stay byte-identical. A synthetic card carrying the flag (a distinct MV cap)
  gets the mechanic with zero core edits (test:
  `graveyard-recast-and-library-top-flags.test.ts`).
- **Bolas's Citadel** cast-top-for-life — RESOLVED (2026-07-09): a
  `castFromLibraryTop` behavior flag (`{method:'citadel', costMode:'life'}`),
  read via `libraryTopCostMode` / `controlsLibraryTopCaster` (utils.ts) — no
  entityId.
- **Agatha's Soul Cauldron** graft subsystem — RESOLVED (2026-07-09): decomposed
  into TWO orthogonal declarative flags on the card def —
  `graftsExiledAbilities: {donorTypes, recipientTypes, recipientCounter}` (the
  cross-card ability graft; Agatha `{['creature'],['creature'],'plus1'}`) and
  `anyColorForAbilities: {sourceTypes}` (spend mana as any color for those
  permanents' ability activations; Agatha `{['creature']}`). Core reads both via
  `getCardBehavior` (helpers `activeGraftSources` / `graftDonorTemplates` /
  `isGraftRecipient` / `spendAnyColorForAbility`, utils.ts) — no entityId. The
  `exiledWith` counter and `graft_<donor>_<k>` mana keys persist byte-identical. A
  synthetic card with DIFFERENT filters (artifact/artifact/`charge`) gets the
  mechanic with zero core edits (test: `graft-and-any-color-flags.test.ts`).
- The card-named TOP-LEVEL action **`CRABOMINATION_EXILE`** — RESOLVED
  (2026-07-09): deleted from the core registry; its body is now Crabomination's
  `continuations.exile` (cards/crabomination/card.ts), reached through the
  generic `CARD_CONTINUATION` trampoline (below). No card id in `mtg/actions.ts`.
- **`postUginColoredExile`**'s hardcoded template ids — RESOLVED (2026-07-09):
  the util now takes a `templateId` parameter (call sites pass `behavior.id` /
  the card's own id); it names no template ids. `grep -n "ugin"
  src/dsls/mtg/utils.ts` → zero.
- The structural pressure behind those two — **`GENERATE_RANDOM`'s `then`
  requires REGISTERED action types** (the continuation is dispatched by TYPE
  through the engine registry), which pushed card-specific continuations up into
  the core action registry — is RESOLVED (2026-07-09) by the `CARD_CONTINUATION`
  trampoline: ONE generic internal action carrying `{templateId, key, ...params}`
  that looks the card def up and invokes `continuations[key]`. NEW-CLIENT RULE:
  a card's roll follow-ups go in its `continuations` map (built with
  `cardContinuation(templateId, key, params)`), NEVER a new registry action. The
  genuinely GENERIC random-continuation actions stay in core (they name no card
  and serve many): `DISCARD_AT_RANDOM` (Hymn, Mind Twist), `IMPULSE_RANDOM_GRAVEYARD`
  (Tersa), `IMPULSE_TOP_OF_LIBRARY` (Urza), `REVEAL_RANDOM_HAND_CARD` (Urza's
  Bauble), `COIN_FLIP_DAMAGE` (Mana Crypt — data-driven `{playerId, amount,
  sourceId}`, reusable by any lose-a-flip rider).

The recast/cast-from-zone latches, the cross-card graft, and the
random-continuation trampoline are all DONE (2026-07-09):
`graveyardRecast`/`castFromLibraryTop`/`graftsExiledAbilities`/`anyColorForAbilities`
flags and `CARD_CONTINUATION` are the templates — a new graveyard-recast,
top-of-library, ability-graft, or roll-follow-up card needs zero core edits. This
bucket is now CLEAR of the tracked offenders. Keep it that way: don't add NEW
`entityId === '<card>'` core checks or NEW card-named registry actions — extend a
flag (the `graveyardRecast` / `graftsExiledAbilities` shape) or add a
`continuations` entry instead.

### (c) Parked — deliberate, revisit eventually

Reviewed 2026-07-09 and consciously deferred (not forgotten). None blocks
current work; pick up opportunistically or when the trigger condition fires:

- **Greedy-bot rules drift**: bot policies (`simulation/greedy.ts`,
  `mtg-greedy.ts`) read card defs directly (taunt, per-template choice
  policies) — each new mechanic silently degrades bot play. Trigger: bots
  visibly misplaying a new mechanic.
- **`cards/system/` regrouping**: 21 turn-structure choice templates and ~73
  tokens/emblems live alphabetically among real cards in `mtg/cards/`.
  Navigability-only; the registry model is sound. Trigger: next big card wave.
- **GA element-identity deck legality**: not derivable from current pool
  metadata; `validateGrandArchiveDeck` enforces the structural half and
  documents the gap. Trigger: pool metadata gains identity tags.
- **7 unmigrated `stampGrantedCast` candidates** (snapcaster, dauthi,
  fallen_shinobi, appa, aang_swift_savior, ephemerate, fury): their stamp sets
  genuinely differ (flashback destination, standing impulse, cast windows).
  Trigger: a helper option that absorbs a variant cleanly.
- **HS flattened trigger firings**: two same-player draw-triggers in one
  instant would race the deck top; no current card hits it. Fix pattern
  exists (GA's `sequenceTriggerFirings`). Trigger: first HS card that mints
  two same-event draws.
- **HS taunt is template-only**: a future "gain Taunt" effect would be
  invisible to the attack guard. Trigger: first taunt-granting effect.
- **`playerDelta` reducer-coupling note**: the per-viewer journal replay
  re-runs engine reducers; fine while reducers stay pure and their enqueues
  are visibility-irrelevant. Awareness item, no action.
- **ETB self-gate prelude duplication (~112 cards)**: the
  `payload.entityId !== self.id` + controller-lookup prelude is copied per
  ETB trigger; an `etbTrigger` builder would absorb it. Large mechanical
  sweep, zero behavior change. Trigger: next big card wave (do it then, once,
  rather than piecemeal).
- **Reflexive DRAW from triggers**: token mints are collision-proof now, but
  a trigger that directly returns multiple DRAW_CARD continuations can still
  race the deck top in one batch (same family as the HS flattened-firings
  note above). Trigger: first card that mints two same-event draws.

## Removed documents (2026-07 docs cleanup)

`docs/grand-archive-plan.md`, `docs/ga-oracle-texts.md`, and
`docs/ga-rules-verified.md` were temporary working documents, deliberately
deleted before the repo was put under git (2026-07-04). Older references to
them (e.g. in `memory/`) are historical; the GA plan is complete through
Wave 4 and verified card texts come from `api.gatcg.com` (send a
`User-Agent` header). Do not recreate these docs.

## Workspace split note (2026-07-12)

MTG moved to the top-level `@cardinal/mtg` workspace: `src/dsls/mtg/<x>`
paths in the entries above now read as `mtg/src/<x>`. The catalog remains
THE single cross-DSL pattern reference for all games in both workspaces.
