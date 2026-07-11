# Dogfooding batch 3 (2026-07-11) — COMPLETE (final suite 4592/4592 green)

Rules: fix the CLASS not the instance; per item, explain why the suite missed
it or add the missing guard axis; UI fixes sweep ALL applicable UI patterns.
Work SEQUENTIALLY (no simultaneous agents — policy 2026-07-11). Status marks:
[ ] open  [~] in progress  [x] done+verified.

## A. Search/choose modal — REGRESSION + incomplete class fix (START HERE)
[x] Plainscycling — FIXED + guarded (2026-07-11). ROOT CAUSE: cycling_search
    hand-rolled validateAnswer (missing-cardId = decline) with NO
    enumerateAnswers; the generic soup's key list lacks `cardId`, so every
    offer validated as a DECLINE — all conformance stayed green while the seat
    could not express a take; every user click resolved as decline (modal
    closed, no card). FIX: cycling_search now uses searchAnswerHooks (one
    filter → both hooks; defensive on missing params for totality). CLIENT:
    new search family in choices.ts renderGeneric — detects single-{cardId}
    shape, renders the WHOLE revealed deck (legal green+interactive, rest
    dulled+inert), stage+CONFIRM (PoolMode bridge in both grids), DECLINE arm.
    GUARD upgraded: mtg-decision-render scenario D now asserts whole-pile +
    exact interactive set + stage-not-submit + confirm-resolves, and a NEW
    scenario E exercises cycling_search_pick itself (family coverage, not
    scenario coverage). DISCOVERED ADJACENT: id-ARRAY answers ({cards:[…]}
    Nissa, crew) fall through answerCard to raw text buttons — that IS the
    Crew names-not-art item; next.
[x] Modal card sizes — DONE (2026-07-11): BOTH grids now compute FILL-THE-
    VIEWPORT defaults (fixed grid: max scale over row-count candidates that
    fits width+card band, cap 1.25; scroll grid: sqrt(area/(n·cardArea)),
    0.55–1.2) with modalCardScale as a taste multiplier on top; pref bounds
    widened 0.7–2.0 → 0.5–3.0 (accessibility extremes).
[x] Manamorphose overlap — DONE (2026-07-11): generic button row wraps
    width-aware (rows of floor((W-200)/360), bottom-anchored) instead of one
    fixed-stride row. Same surface serves every soup-button choice.

## B. Decision-render class stragglers
[x] Crew card names — DONE + verified (2026-07-11): cast-dialog A+B PASS
    (zenith search via new stage+CONFIRM family; FoW pitch via the card-face
    payment picker), decision-render 12/12, tsc + headless green. WHY MISSED: crew is
    a PAYMENT (tapCreatures costComponent) composed in table.ts's openPicker —
    a third surface (choice overlay ≠ target picker ≠ payment picker); batch 2
    fixed answers in the choice overlay only. CLASS FIX: openPicker options
    accept `card?` and render the actual face above the label (both payment
    call sites tagged: tapCreatures/crew + pitch/exile element payments — one
    widget change upgrades every card-decision picker). tsc + headless green;
    cast-dialog (drives the pitch picker live) + decision-render verifying.
    NOTE: id-ARRAY choice answers ({cards:[…]} Nissa) still render as text
    buttons in the choice overlay — separate remaining sub-item.
[ ] Sandstorm Salvager's golem tokens have no art while other golem-minters do
    — token template id mismatch at its minting site (audit checked wrong-art,
    not per-site template ids). Fix + make the token-art audit enumerate
    MINTING SITES, not just template files.

## C. Rules/DSL bugs
[x] Phantasmal Image — DONE (2026-07-11): full suite 4588/4588, goldens
    unchanged. TWO bugs:
    (1) SAME CLASS as cycling: optional-key validator + no enumerateAnswers →
    soup pseudo-answers ({card:x}…) all validated as DECLINES; the client drew
    fake targets whose pick silently declined → 0/0 → SBA death ("it just
    dies"). FIX: authored enumerateAnswers (battlefield creatures ≠ shell +
    explicit {target:null}); validator now REJECTS missing-key answers.
    (2) The "dies before choosing" log was REAL: the zero-toughness SBA killed
    the shell in the SAME settle that posts the mirror choice (in paper the
    copy is a REPLACEMENT, CR 614.13 — never exists as a 0/0). FIX: new
    `asEntersDecision` behavior flag (types.ts) — SBAs skip the shell until
    the resolution stamps `asEntersResolved` (every arm; decline then dies
    normally). 7/7 card tests incl. 2 new regression locks.
    ENGINE-HARDENING FINDING (needs user approval — frozen dir): the
    MODIFY_ENTITY_COUNTER reducer silently no-ops on an unknown payload key
    (counterId vs counterKey typo cost a debug cycle); it should throw like
    MODIFY_COUNTER does.
    CLASS GUARD DELIVERED (2026-07-11): the MASQUERADE law. A static probe
    found 63 templates with the "missing key ⇒ decline" pattern. Fixed at the
    CHOKEPOINT, not per-template: genericChoiceAnswers now drops any candidate
    that looks meaningful (ids/players/colors/numbers — not null/boolean/
    undefined), validates, and resolves IDENTICALLY to the accepted {} baseline
    (resolveChoice is pure — exact comparison). All 63 cured at once; phantom
    player/color/number buttons ("non-card options below the cards") gone with
    them. Pool-wide law locked by
    tests/choice-decline-masquerade-lint.test.ts: a template offering
    meaningful answers where NONE escapes the baseline = red (whole-template
    inexpressibility — the disease shape; single no-op arms in a given state,
    e.g. Endurance at an empty graveyard, are legitimate and runtime-dropped).
    This also addresses the Tishana-ETB phantom-target list (illegal/knowledge
    cards + non-card rows = masquerades; duplicates = renderGeneric dedup).
[x] Pest Infestation up-to-X — DONE both halves (2026-07-11). Client:
    enterTargetMode reads maxTargets ('x' resolves vs the cast's x),
    TargetStage min/max WAS already multi-capable (runtime/, game-agnostic) —
    just never wired; confirmTarget composes payload.targets = staged array;
    CONFIRM labels (n/max). tsc + headless 13/13 + pest/FoV/enumeration 18/18
    green. NOTE for combat attack-split UI: TargetStage.maxTargets is the
    shared staging base per user directive. Original: Class audit:
    only pest_infestation (max 'x') + force_of_vigor (max 2) have arity >1;
    the "up to one" cards (impractical_joke, loran, teferi_time_raveler,
    wrenn_and_six, nissa fetch) are served by single-staging + untargeted arm.
    DONE: MtgCardDef.targetArity {max: number|'x'} (types.ts), enumCastShapes
    stamps `maxTargets` on single offers (offers STAY singles — the client
    composes), both cards declared. CLIENT HALF REMAINING: table.ts
    enterTargetMode reads maxTargets off any offer (resolve 'x' from the
    composed cast payload's x), TargetStage gains multi mode (toggle
    accumulates to max, stagedAll), dressTargetStage aims/labels
    'CONFIRM (n/max)', confirmTarget composes payload.targets = stagedAll.
    Same staging surface is the intended shared base for combat attack-split
    UI (user directive). Locks: pest card.test 2-target dispatch; client
    verify via cast-dialog or decision-render addition.
    ALSO DONE en route: engine-core hardening (approved) —
    MODIFY_ENTITY_COUNTER throws on missing/typo'd counterKey, bad operation,
    undefined value, and add-type mismatches w/ type-correct identity (purely
    structural, game-agnostic). Full suite 4590/4590 green.
[x] Forth Eorlingas — DONE (2026-07-11): locks added (batch test asserts NO
    order_triggers choice for two attackers; new game-over-voids-choices test),
    6/6 green, tsc clean. Original notes:
    (1) trigger now `coalesceBatch: true` (the Ajani pattern) — ONE firing per
    damage batch scanning coalescedActions, no more N identical order-screen
    entries; (2) SYSTEMIC: game_over now VOIDS all pending choices in the MTG
    settle (REMOVE_ENTITY after the sweepGameOver latch — settles cascade, so
    the client's next sync clears the stuck overlay). tsc + card 7/7 + goldens
    green. TO ADD: card.test locks — two attackers → one firing/no order
    choice; game_over with a pending choice → choices removed next settle.
[ ] Summoning-sickness icon shows on HASTED creatures; class: ALL status
    icons/badges must derive from the LIVE folds (hasKeyword/calculate*), never
    printed template props — e.g. granted flying shows the fly icon. Sweep all
    badge surfaces; add a guard (icon vs fold parity for a hasted + a
    flight-granted creature).

## D. Netplay/UX features
[x] Takeback mid-choice — FIXED structurally (2026-07-11). ROOT CAUSE: the
    choice overlay is a full-stage eventMode='static' container + dim ABOVE
    the table (Z.overlay+2), swallowing session-bar clicks (REQUEST TAKEBACK
    and LEAVE GAME both). CLASS FIX: session meta-controls mount ABOVE all
    modal overlays (controller re-parents the InfoColumn to root at
    Z.overlay+3 via table.sessionLayerReady/sessionLayer) — out-of-band
    session actions are never blocked by in-game modals. The session layer
    itself already had no choice-gating (canTakeback is log-based only).
[x] Combat attack-split — VERIFIED SHIPPED (2026-07-11): cycleAttackerTarget
    (5 sites, table.ts) + setTargetChip (cardSprite) present; combat-choice +
    planeswalker-attack headless tests pass. The dogfood note came from a VPS
    build predating the batch-2 combat redesign — next git pull delivers
    per-attacker chips (click a staged attacker's chip to cycle its target
    independently). Shared-staging future: TargetStage.maxTargets is the base.
[>] "Submit bug report" button — DEFERRED to hardening (user, 2026-07-11):
    game state is a lot of data (lags any paste target); needs a designed dump
    process (where reports land, retention) first. Folded into
    DEFERRED-STRENGTHENING item 3 (repro-harvest) — the (seed, action-log)
    form is small (not full state), which IS the answer to the size problem;
    design the dump destination when picked up.

## Follow-ups landed
- ENTER-AS-COPY CLASS AUDIT (user directive 2026-07-11): three cards use
  becomeCopyOf. Phyrexian Metamorph had BOTH phantasmal bugs live (0/0 shell,
  no exemption, soup answers) — fixed identically (flag + authored
  enumerateAnswers + strict validator + stamps-after-copy in every arm).
  Superior Spider-Man (healthy 4/4, authored answers already) got flag +
  stamps for uniformity (a static debuff could SBA his shell mid-choice).
  CLASS LOCK added to the masquerade lint: any card source using becomeCopyOf
  must declare asEntersDecision AND stamp asEntersResolved — a 4th copy card
  cannot ship without the machinery. 20/20 card tests + 2/2 lints green.
- Token art: golem_3_3_token was missing (Salvager + Legion Extruder) — the
  NEW minting-site audit (engine/scripts/audit-token-art.mjs) found 9 MORE
  missing token arts (beast 4/4, construct 4/4, faerie, monk, monster role,
  robot, 2 spirits, traveler_spirit); all 10 fetched from Scryfall. Audit now
  covers all 61 minted templates; PROCEDURAL_OK allowlist for deliberate
  frames. NOTE: rsync assets/ to the VPS before next build.
- Phantasmal Image RE-ENTRY loose end (user-flagged 2026-07-11): CONFIRMED
  REAL — enterBattlefieldReset didn't clear `asEntersResolved`, so a blinked/
  bounced Image's second copy choice would lose the SBA exemption (premature-
  death bug returns on that path). FIXED at the entry chokepoint (CR 400.7
  reset list) + BONUS BUG the test caught: becomeCopyOf CLOBBERED the stamp
  (counters rewritten wholesale) — stamp now applies after the copy. Locked by
  the distilled re-entry test (stale stamp in hand → real recast → mirror
  pends + shell survives). 8/8 green.
- Engine-core hardening (user-approved): MODIFY_ENTITY_COUNTER now throws on
  missing/typo'd counterKey, invalid operation, undefined value; 'add' is
  type-checked with type-correct identity ('' vs 0 — no more '0R'). Purely
  structural, game-agnostic. Suite 4590/4590.
- Live status icons: badges now derive from live folds — sickness badge
  suppressed by hasKeyword(haste); flying badge (☁) appears on GRANTED flying
  too. Class comment forbids raw-counter/printed-prop predicates in badges.

## Suite-gap ledger (fill as diagnosed)
- Batch-2 exactness guard seeded ONE search scenario (forest tutor) — cycling
  uses a sibling path it never exercised. Guards must enumerate FAMILIES, not
  scenarios.
