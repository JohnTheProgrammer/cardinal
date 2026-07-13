import { GameDefinition, GameState, GameAction, HydratedEntity, Effect } from '@cardinal/engine/engine/types.js';
import type { InteractionShape } from '@cardinal/protocol';
import { createPriorityPhase, createPriorityAction, foldStatModifiers, modifierAppliesTo, sweepEffects, collectTriggerFirings, sweepGameOver, gameOverError, mintFromSeq, drawTopCard } from '@cardinal/engine/dsls/shared.js';
import {
    modifyEntityCounter, moveEntity, placeEntity, removeEntity, internalOnly,
    findEntity, getCardBehavior, getBehaviorByTemplateId, shuffle, addModifier, addTrigger,
    removeEffect, revealEntity, concealEntity, visibleToOwner, visibleToNone,
} from '@cardinal/engine/engine/index.js';

// ─── Card & Instance Definitions ─────────────────────────────────────────────

/** Mutable per-instance state (battlefield permanents and stack objects — never
 *  on templates or cards sitting in hand/deck). */
export interface MtgInstanceCounters {
    /** Tapped permanents can't be tapped again (for mana, attacks, …) until untapped. */
    tapped?: boolean;
    /** Creature only: true from entering the battlefield until the start of its
     *  controller's next turn (cleared at untap). Sick creatures can't attack
     *  (unless they have haste); they CAN block. */
    summoningSickness?: boolean;
    /** Creature only: damage marked this turn. Lethal (>= toughness) → the death
     *  SBA destroys it; otherwise it wears off at cleanup (CR 514.2). */
    damage?: number;
    /** Creature only: declared as an attacker this combat. Cleared at end of combat. */
    attacking?: boolean;
    /** Creature only: the id of the attacker this creature blocks ('' when not
     *  blocking). Cleared at end of combat. */
    blocking?: string;
    /** Attacker only: at least one blocker was declared against it this combat.
     *  Lives on the ATTACKER (not inferred from surviving blockers) because
     *  "blocked" is sticky: an attacker whose blockers all die stays blocked
     *  and deals no combat damage (CR 510.1c, no trample). Cleared at end of
     *  combat. */
    blocked?: boolean;
    /** Stack object only: the player who cast this spell. A card on the global
     *  stack has no per-player field partition, so control is persisted here. */
    controller?: string;
    /** Stack object only: cast-time target ids, comma-joined. Chosen when the
     *  spell is CAST, consumed (and re-validated — the fizzle rule) when it
     *  RESOLVES. Persisting choices on state is what lets a spell resolve later
     *  than it was cast — the essence of the stack. */
    targets?: string;
    /** Ability stack-object only: the permanent whose ability this is. */
    source?: string;
    /** Impulse exile ("you may play that card until end of turn", Emberheart
     *  Challenger): who may play this exiled card, and during which turn.
     *  Self-expiring — the permission is a turn-number comparison in the
     *  CAST_SPELL/PLAY_LAND guards, no cleanup sweep needed; an unplayed card
     *  stays in exile forever (the actual rule). */
    impulsePlayableBy?: string;
    impulseTurn?: number;
    /** Black Widow, Super Spy: the impulse grant also lets "mana of any type be
     *  spent to cast that spell" — CAST_SPELL rewrites the exiled card's colored
     *  pips to generic when this is set (spendAsAnyColor). */
    castAnyColor?: boolean;
    /** Planeswalker only: current loyalty. Damage removes loyalty instead of
     *  marking damage; at 0 or less the SBA puts it in the graveyard. */
    loyalty?: number;
    /** Attacker only: the id of the planeswalker this creature attacks, or ''
     *  for the defending player. Cleared at end of combat. */
    attackTarget?: string;
    /** Jaya's −2 ("whenever you attack this turn…"): the marked creature and
     *  the turn the mark lives in — self-expiring like impulse permissions. */
    ambushTarget?: string;
    ambushTurn?: number;
    /** Attached permanent (aura/Role token) only: the id of the creature it
     *  enchants. Detachment is death: the SBA puts an aura whose host left the
     *  battlefield into the graveyard (CR 704.5m). */
    attachedTo?: string;
    /** Choice pseudo-entity only: the player who owes this decision. While the
     *  choice is pending, every other player (and every non-choice action) is
     *  frozen — see pendingChoiceError. */
    chooser?: string;
    // NOTE: the old `exileOnDeath` instance counter is gone — "if it would die
    // this turn, exile it instead" (Obliterating Bolt) is now a
    // `kind: 'replacement'` effect (key 'exile_on_death') in state.effects,
    // dispatched through MTG_REPLACEMENTS by the replaceAction hook.
    /** Permanent +1/+1 counters (CR 613.4 layer 7d): applied AFTER the modifier
     *  fold in calculatePower/calculateToughness — CDAs and pumps first,
     *  counters last, exactly the layer order this pool needs. */
    plus1?: number;
    /** Creature only: took damage from a deathtouch source this turn — the
     *  death SBA treats ANY marked damage as lethal (CR 702.2b). Wears off
     *  with damage at cleanup. */
    deathtouched?: boolean;
    /** Stack object only: cast-time OPTIONAL COST choices, comma-joined keys
     *  ('kicker', spree mode names). Persisted at CAST like targets; read back
     *  by resolveEffect via chosenOptions(). */
    options?: string;
    /** Stack object only: per-mode target mapping, JSON-encoded
     *  Record<optionKey, targetIds[]> — the flat `targets` counter still holds
     *  the union (the fizzle rule and counter-targeting read it). */
    optionTargets?: string;
    /** Dynamic per-ability activation counts (`activations_<abilityId>`) for
     *  "activate only once each turn" — reset at cleanup. The index signature
     *  also admits any raw per-instance data a future card needs; the engine
     *  treats instance counters opaquely either way. */
    [key: string]: number | boolean | string | undefined;
}

export interface MtgCardDef {
    id: string;
    name: string;
    /** Oracle text for display (client-facing; the ENGINE never reads it).
     *  Where the implementation simplifies the printed card, this states the
     *  IMPLEMENTED behavior — the card's comment records the divergence. */
    text?: string;
    /** Art asset filename under src/dsls/mtg/assets/. Clients default to
     *  `<id>.jpg` by convention; set only to share or override art. */
    art?: string;
    /** Card types, PRIMARY FIRST ('creature', 'artifact', … — or the system
     *  kinds 'ability' | 'choice' | 'emblem'). Each entry keys into `cardTypes`
     *  and the engine merges the prototypes in declaration order (own def
     *  last), so a dual-typed card (`['artifact', 'creature']`) inherits both
     *  — put the behaviorally dominant type FIRST. Rules questions ("is this a
     *  creature?") go through `hasCardType`/`isPermanent`, never `types[0]`;
     *  classifications like "permanent"/"spell" stay DERIVED, never stored —
     *  storing implicit types denormalizes the data and lets it drift. */
    types: string[];
    /** Supertypes (Legendary, Basic, Snow, …) — orthogonal to `type`, data-only
     *  until a rule reads them (e.g. the legend rule SBA). */
    supertypes?: string[];
    /** Subtypes (Spirit, Pirate, Faerie, Island, …) — data-only until a rule
     *  reads them (Spell Stutter's Faerie count will). */
    subtypes?: string[];
    /** Mana cost string, e.g. '1U'. UPPERCASE letters are colored pips, digits
     *  are generic, 'X' is an X pip (payload.x scales it), and a LOWERCASE
     *  letter is a PHYREXIAN pip of that color ('1bb' = {1}{B/P}{B/P} —
     *  payable with the color or 2 life via payload.payment.phyrexianLife).
     *  Lands have no cost (they are played, not cast). */
    manaCost?: string;
    /** Colors, for rules that read them (pitch-cost filters, "nonblack").
     *  OPTIONAL def data — when absent, derived from manaCost pips by
     *  `cardColors()`. Set explicitly only when the derivation is wrong
     *  (colored token with no cost, color indicator). */
    colors?: string[];
    /**
     * ALTERNATIVE costs — casting METHODS ("you may [pay X] rather than pay
     * this spell's mana cost", CR 118.9): chosen at announcement via
     * `payload.method` (absent = the printed cost). DECLARATIVE like
     * optionalCosts — the map is serializable data a client renders its cast
     * dialog from; `available` is the enforcement hook (per-method
     * conditions: "if it's not your turn", "if you control a Swamp").
     * Non-mana components name entries in MTG_PAYMENT_KINDS; the player's
     * concrete choices (which cards) ride `payload.payment`.
     */
    alternateCosts?: Record<string, {
        /** Display text for clients. */
        name: string;
        /** Method precondition beyond payability — absent means always. */
        available?: (
            state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
            card: MtgCardInstance,
            casterId: string
        ) => true | string;
        cost: MtgCostComponents;
    }>;
    /** Cycling {N} (CR 702.29): discard this card from hand for its cycling
     *  cost, put a draw ability on the stack. Dispatched via CYCLE_CARD. */
    cycling?: { cost: string; search?: { subtypes: string[] } };
    /** "When you cycle this card, …" (CR 702.29e — Vizier of Tumbling Sands).
     *  Minted by the CYCLE_CARD chokepoint beside the cycling_draw ability:
     *  `abilityKey` names the card's lifted ability; `aimChoiceKey` (optional)
     *  makes it a TARGETED trigger — minted `targetsPending` with the card's
     *  named aim choice posted, skipped entirely on an empty target universe
     *  (the empty-universe-skip discipline). */
    cycleTrigger?: { abilityKey: string; aimChoiceKey?: string };
    /** Miracle (CR 702.94): the FIRST card you draw each turn, if it has a
     *  miracle cost, may be revealed. If it is, a triggered ability allows it
     *  to be cast for that cost. Modeled via an `alternateCosts.miracle` entry
     *  gated on a `castWindow` stamp which the trigger applies when resolving. */
    miracle?: boolean;
    /** Bestow (CR 702.103): an enchantment-creature card that may be cast as
     *  an Aura for this alternative cost, targeting a creature. Cast for
     *  bestow it enters ATTACHED (a `bestow`-marked permanent whose
     *  `attachedTo` is set); a self-targeting layer-4 row strips 'creature'
     *  while attached (it's an Aura, not a creature — the reconfigure shape),
     *  and a `bestow_boost` aura modifier applies its buff to the host. When
     *  the host leaves, the 704.5m SBA (mtg/index.ts) does NOT bin a bestow
     *  permanent — it clears `attachedTo`, so it becomes a creature on the
     *  battlefield. The card ALSO carries an `alternateCosts.bestow` entry (the
     *  cost the cast pipeline prices/pays); this field is the marker the SBA,
     *  `validateTargets`, and `resolveSpell` branch on. */
    bestow?: MtgCostComponents;
    /** Basic mana ability: the mana added to the controller's pool when this permanent
     *  is tapped for mana (e.g. 'U' for an Island). Absent → no mana ability.
     *  A permanent with SEVERAL mana abilities uses `manaAbilities` instead. */
    producesMana?: string;
    /** Multiple mana abilities (Rockface Village; the any-color rocks get one
     *  key per color), keyed for ACTIVATE_MANA_ABILITY's `abilityKey` payload.
     *  `restriction: 'creature'` mana goes to the creature-spells-only pool.
     *  Cost flags beyond the default {T}: `sacrificeSource` (Lotus Petal,
     *  Black Lotus), `noTap` (Lion's Eye Diamond sacrifices without tapping),
     *  `discardHand` (LED), `instantSpeedOnly` (LED: NOT usable mid-payment/
     *  mid-choice — the famous restriction). Sacrifice-cost abilities are
     *  never auto-planned by planManaPayment (implicitly destroying the
     *  player's permanents to pay a cost is not a simplification, it's a
     *  blunder) — activate explicitly, then cast off the float. */
    manaAbilities?: Record<string, {
        produces: string;
        /** Dynamic production (Gaea's Cradle, Tolarian Academy) — overrides
         *  `produces` when present; evaluated at activation AND plan time
         *  (same state → same answer). Keep `produces` as the display hint.
         *  The optional `payload` is the activation's `payload` (undefined at
         *  plan time): a chooseable-split ability (Vivi's "X mana in any
         *  combination of {U}/{R}") reads its split from it. */
        producesDynamic?: (
            state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
            controllerId: string,
            payload?: Record<string, unknown>,
        ) => string;
        /** "Activate only once each turn" — ACTIVATE_MANA_ABILITY gates on and stamps an
         *  `activations_<key>` counter (cleanup-swept, like stack abilities).
         *  Never auto-planned (a once-per-turn resource, like exhaust). */
        oncePerTurn?: boolean;
        restriction?: 'creature' | 'artifact' | 'legendary'
            /** Cavern of Souls: spendable only on creature spells of the
             *  SOURCE's counters.chosenType; floats into the typed pool
             *  tagged with that type; any spend stamps cantBeCountered. */
            | 'chosenType';
        /** Haste rider (Arena of Glory): the produced mana goes to the
         *  `floating_mana_haste` pool. Unlike `restriction`, it is NOT a
         *  spend gate — the mana pays for anything — but if it is spent on a
         *  creature spell, that creature gains haste until end of turn. */
        hasteRider?: boolean;
        /** Exert cost (Arena of Glory's second ability): a stun counter goes
         *  on the source as part of the cost, so it won't untap next untap
         *  step (CR 122.1c — the engine's faithful model of exert). Never
         *  auto-planned (a resource the player spends deliberately). */
        exertSource?: boolean;
        /** A mana cost paid to activate this MANA ability (Chromatic Star's
         *  {1}, Loot's {G}) — planAndPay'd by ACTIVATE_MANA_ABILITY, never the stack. */
        manaCost?: string;
        /** Exhaust mana abilities (Loot): all keys sharing a group are
         *  latched together, once EVER (`exhausted_<group>`). */
        exhaustGroup?: string;
        sacrificeSource?: boolean;
        /** "Sacrifice a [subtype]:" rider (Orcish Lumberjack's Forest) — the
         *  chosen permanent id rides payload.sacrifice. Never auto-planned. */
        sacrificePermanent?: { subtype: string };
        /** "Tap an untapped [type] you control:" mana-ability cost (Urza, Lord
         *  High Artificer's "Tap an untapped artifact you control: Add {U}").
         *  The chosen permanent id rides payload.tapCost; ACTIVATE_MANA_ABILITY taps it (the
         *  source itself is spared via `noTap`). Never auto-planned — tapping a
         *  permanent is a resource the player must spend deliberately. */
        tapPermanent?: { type: string };
        /** "Remove N <counter> counters from this permanent:" mana-ability
         *  cost (Pentad Prism's charge-for-any-color). Paid at activation by
         *  ACTIVATE_MANA_ABILITY; never auto-planned (spends a stored resource). */
        removeCounter?: { counterKey: string; count: number };
        noTap?: boolean;
        discardHand?: boolean;
        instantSpeedOnly?: boolean;
        /** "Pay N life:" rider (horizon lands, Mana Confluence). Life-costed
         *  abilities are NEVER auto-planned — float manually. */
        lifeCost?: number;
        /** "~ deals N damage to you" rider (Ancient Tomb). Also never
         *  auto-planned (the plan must not spend hidden resources). */
        selfDamage?: number;
        /** "Activate only if you control a [subtype]" (the verges) — any
         *  listed subtype satisfies. Checked by ACTIVATE_MANA_ABILITY and the plan. */
        onlyIfControlsSubtype?: string[];
        /** Arbitrary availability gate (Urza's Saga chapter I grants its
         *  mana ability — modeled as printed-but-gated on lore ≥ 1).
         *  Evaluated by manaOptionsFor, so ACTIVATE_MANA_ABILITY / the plan / enumeration
         *  all agree. */
        availableIf?: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, perm: MtgCardInstance) => boolean;
    }>;
    /** Creature stats (on template; combat math reads these when combat exists). */
    power?: number;
    toughness?: number;
    /** Planeswalker only: printed starting loyalty (becomes the `loyalty`
     *  instance counter on entry; damage removes it, CR 120.3c; 0 → dies). */
    loyalty?: number;
    /** Battle only (CR 310): printed starting defense (becomes the `defense`
     *  instance counter on entry; damage removes it; 0 → DEFEATED: exiled,
     *  then its backFace is cast — the SBA puts the back face on the stack).
     *  In two-player games the opponent implicitly protects every Siege. */
    defense?: number;
    /** Lightshield Array: while a permanent with this flag is on any
     *  battlefield, DECLARE_ATTACKERS stamps each attacker's
     *  `attackedThisTurn` counter (cleanup-wiped with the combat marks).
     *  Gated so it is inert (golden-neutral) otherwise — the
     *  tracksDamageSources pattern. */
    tracksAttackers?: boolean;
    /** Evasion keyword: can only be blocked by creatures with flying (reach TBD). */
    flying?: boolean;
    /** May attack (and activate {T} abilities) despite summoning sickness. */
    haste?: boolean;
    /** Excess combat damage may be assigned to the defending player once every
     *  blocker has lethal (CR 702.19). */
    trample?: boolean;
    /** Can't be the target of spells or abilities OPPONENTS control (CR 702.11). */
    hexproof?: boolean;
    /** Deals combat damage in the first-strike step only (CR 702.7). */
    firstStrike?: boolean;
    /** Deals combat damage in BOTH combat damage steps (CR 702.4). */
    doubleStrike?: boolean;
    /** Any nonzero damage this deals to a creature is lethal (CR 702.2):
     *  marks `deathtouched` on the victim; the death SBA honors it. */
    deathtouch?: boolean;
    /** Damage this source deals also gains its controller that much life
     *  (CR 702.15) — simultaneous with the damage, not a trigger; routed
     *  through gainLife (respects cant_gain_life). */
    lifelink?: boolean;
    /** Attacking doesn't tap it (CR 702.20). */
    vigilance?: boolean;
    /** May block creatures with flying (CR 702.17). */
    reach?: boolean;
    /** Can't be blocked except by two or more creatures (CR 702.111). */
    menace?: boolean;
    /** Can't attack (CR 702.3). */
    defender?: boolean;
    /** "Destroy" effects and lethal/deathtouch damage don't kill it
     *  (CR 702.12); it still dies to the 0-toughness SBA (704.5f) and is
     *  sacrificeable. */
    indestructible?: boolean;
    /** Can't be the target of ANY spells or abilities — including its own
     *  controller's (CR 702.18; contrast hexproof). */
    shroud?: boolean;
    /** Shadow (CR 702.28): can block or be blocked by only creatures with
     *  shadow — the mutual check in DECLARE_BLOCKERS (Dauthi Voidwalker). */
    shadow?: boolean;
    /** Ninjutsu (CR 702.49): a from-HAND activated ability, usable only in the
     *  declare-blockers step after blocks are declared — pay `cost` and return
     *  an unblocked attacker you control to hand to put this card onto the
     *  battlefield tapped and attacking (inheriting the returned attacker's
     *  target). Handled by the dedicated NINJUTSU action. */
    ninjutsu?: { cost: string };
    /** Storm (CR 702.40): cast → one stack copy per spell cast before it
     *  this turn (all players), each with a copy_retarget choice. */
    storm?: boolean;
    /** Cascade (CR 702.85): cast → exile from the top of your library until
     *  a nonland card cheaper than this spell; the shared 'cascade' choice
     *  offers the free cast and bottoms the rest in a random order. */
    cascade?: boolean;
    /** Infect (CR 702.90): damage to players lands as poison counters;
     *  damage to creatures lands as -1/-1 counters (negative plus1). */
    infect?: boolean;
    /** Parametric menace: "can't be blocked except by N or more creatures"
     *  (Troll of Khazad-dûm's 3). Plain menace is the N=2 special case but
     *  keeps its keyword flag (grantable). */
    minBlockers?: number;
    /** Ward that ransoms LIFE instead of mana (Sedgemoor Witch's 3). */
    wardLife?: number;
    /** Ward that ransoms a DISCARD instead of mana — "Ward — Discard a card"
     *  (Graveyard Trespasser's 1). Posted as the ward_toll pick, not the
     *  ward_ransom confirm, because the payment is a hand-card choice. */
    wardDiscard?: number;
    /** "This spell can't be countered" — a printed static on the SPELL, read by
     *  targetStackSpell while the card is on the stack (Hexing Squelcher, before
     *  its battlefield static exists). */
    uncounterable?: boolean;
    /** "Spells can't be countered" — EVERY spell, either side (Lier). A
     *  battlefield static scanned by targetStackSpell, abilitiesLost-gated. */
    spellsCantBeCountered?: boolean;
    /** "Each instant and sorcery card in your graveyard has flashback [its
     *  mana cost]" (Lier) — a standing graveyard-cast grant: the ladder offers
     *  method 'lier_flashback' at the printed mana cost, destination EXILE
     *  (CR 702.34a). Battlefield presence-scan, abilitiesLost-gated. */
    grantsInstantSorceryFlashback?: boolean;
    /** "You MAY cast spells from your hand without paying their mana costs"
     *  (Omniscience) — offered as the OPTIONAL casting method 'omniscience'
     *  (enumCastShapes adds the shape; computeCastCost prices it at zero mana
     *  from the controller's hand). The normal-cost cast stays available. */
    freeHandCasts?: boolean;
    /** "Spells you control can't be countered" — a battlefield static (Hexing
     *  Squelcher): targetStackSpell rejects countering any spell whose
     *  controller controls a permanent with this flag. */
    grantsUncounterable?: boolean;
    /** "If ~ would be put into a graveyard from anywhere, shuffle it into
     *  its owner's library instead" (Blightsteel Colossus) — printed
     *  self-only replacement, consulted as def data in replaceAction. */
    shuffleBackToLibrary?: boolean;
    /** "When this Aura leaves the battlefield, that creature's controller
     *  sacrifices it" (Animate Dead / Necromancy — the reanimation-aura
     *  downside). Consulted as def data at the LEFT_BATTLEFIELD chokepoint:
     *  when a permanent carrying this flag leaves and its `attachedTo` host is
     *  still on the battlefield, the host is sacrificed. */
    sacrificeHostOnLeave?: boolean;
    /** "If you cast this any time a sorcery couldn't have been cast, sacrifice
     *  it at the beginning of the next end step" (Necromancy's instant-speed
     *  downside; end step approximates cleanup — no card in-pool distinguishes
     *  them). CAST_SPELL stamps `castAtInstantSpeed` when sorcery timing was
     *  illegal at cast; the card's own delayed trigger reads it. */
    sacIfInstantSpeed?: boolean;
    /** "Players can't gain life" (Sunspine Lynx) — a battlefield static
     *  consulted by gainLife across ALL battlefields (abilitiesLost-gated),
     *  beside the permanent cant_gain_life player brand (Screaming Nemesis). */
    preventsLifeGain?: boolean;
    /** Cavern of Souls: this permanent's mana carries the typed
     *  uncounterable rider — when a cast's payment PLAN taps it and the cast
     *  creature spell's subtypes include the permanent's chosenType counter,
     *  the spell is stamped cantBeCountered (payAndTap; the Delighted
     *  Halfling legendary-lane pattern, keyed by type instead of a pool).
     *  Pre-floated mana loses the rider (pools carry no provenance) — noted
     *  on the card. */
    typedUncounterableMana?: boolean;
    /** "Noncreature spells cost {N} more to cast" (Thalia, Guardian of
     *  Thraben) — a standing tax scanned in castingCost across every
     *  battlefield (symmetric; guard, enumerator, and planner all read the
     *  same folded cost). */
    taxNoncreatureSpells?: number;
    /** "Damage can't be prevented" as a STANDING battlefield static (Sunspine
     *  Lynx) — joins the damage_prevention_off_turn window in applyMtgDamage's
     *  preventionOff switch. */
    damagePreventionOff?: boolean;
    /** Victim-side damage provenance (Etching of Kumano): while a permanent
     *  with this flag is on any battlefield, applyMtgDamage stamps each
     *  damaged creature's `damagedByPlayers` CSV with the damager's
     *  controller. Inert (golden-neutral) otherwise; cleanup wipes the CSV. */
    tracksDamageSources?: boolean;
    /** Weathered Runestone's paired statics: "Nonland permanent cards in
     *  graveyards and libraries can't enter the battlefield" AND "Players
     *  can't cast spells from graveyards or libraries." Consulted at the two
     *  chokepoints: enterBattlefield (origin scan) and the CAST_SPELL
     *  zone-route resolver (graveyard methods + castFromLibraryTop). */
    graveyardLibraryLockdown?: boolean;
    /** "If you would draw a card while your library has no cards in it,
     *  you win the game instead" (Jace WoM, Thassa-adjacent statics) —
     *  consulted by DRAW_CARD's empty-library branch on the drawer's own
     *  battlefield (abilitiesLost-gated). */
    winOnEmptyDraw?: boolean;
    /** Ward {N} (CR 702.21 as of ward's rules): becoming the target of an
     *  opponent's spell/ability posts a pay-or-counter challenge. */
    ward?: number;
    /** Improvise (CR 702.126): each untapped artifact tapped via
     *  payload.payment.tapArtifacts pays for {1} — delve's twin. */
    improvise?: boolean;
    /** Ascend (Ocelot Pride): controlling ten or more permanents latches
     *  the city's blessing (a per-player forever counter). */
    ascend?: boolean;
    /** Multikicker (Everflowing Chalice) / replicate (Lose Focus): the
     *  per-instance cost, paid payload.x times (announced like X). */
    multikicker?: string;
    /** Replicate (CR 702.56, Lose Focus): each multikicker payment also
     *  mints a stack copy with a retarget choice. */
    replicate?: boolean;
    /** Converge (Prismatic Ending): CAST stamps counters.colorsSpent with
     *  the count of distinct WUBRG colors paid for this spell. */
    tracksColorsSpent?: boolean;
    /** Sage of the Skies: "when you cast this, if you've cast another spell
     *  this turn, copy this spell" — one stack copy when a prior cast exists. */
    copyOnSecondSpell?: boolean;
    /** Ugin, Eye of the Storms: "When you cast this spell, exile up to one
     *  target permanent that's one or more colors." A cast-time rider consulted
     *  in CAST_SPELL execute (the storm/copyOnSecondSpell slot) — posts the
     *  shared `postUginColoredExile` aim, keyed to the spell on the stack.
     *  Gated on the flag, so it's inert (golden-neutral) for every other card. */
    exileColoredOnCast?: boolean;
    /** Emrakul, the Aeons Torn: "When you cast this spell, take an extra turn
     *  after this one." A cast-time rider consulted in CAST_SPELL execute (the
     *  storm/copyOnSecondSpell slot) — bumps the caster's `extra_turns` counter.
     *  Gated on the flag, so it's inert (golden-neutral) for every other card. */
    extraTurnOnCast?: boolean;
    /** Zirda: your non-mana activated abilities cost {N} generic less.
     *  Summed across controlled permanents. */
    reduceAbilityCost?: number;
    /** Scoped non-mana activated-ability reduction (Forensic Gadgeteer:
     *  artifact abilities only; Mutagen Man: artifact TOKENS). */
    reduceAbilityCostFor?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        source: MtgCardInstance
    ) => number;
    /** "This effect can't reduce the mana in that cost to less than one mana"
     *  (Zirda, Forensic Gadgeteer). OPT-IN: without it a reducer can take a
     *  generic-only cost to {0} (Mutagen Man, which has no floor clause). */
    abilityCostFloor?: boolean;
    /** Rebound (CR 702.87): cast from HAND → exiles as it RESOLVES (not
     *  when countered/fizzled) + a free next-upkeep recast window. */
    rebound?: boolean;
    /** "N damage divided as you choose among any number of target
     *  creatures[/planeswalkers]": payload.division rides the announcement
     *  ({targetId: amount}, each ≥1, summing to total; keys = targets). */
    damageDivision?: { total: number; among: 'creatures' | 'creatures_planeswalkers' };
    /** CR 608.2b/c — the spell's targets are INDEPENDENT ("destroy up to two
     *  target ~", "N damage divided among any number of target ~"). At
     *  RESOLUTION each target's legality is judged on its OWN (validateTargets is
     *  re-run per single target); the spell fizzles ONLY if EVERY target is now
     *  illegal, otherwise it resolves affecting just the still-legal ones (its
     *  resolveEffect must iterate/skip). Absent (the default) = all-or-nothing:
     *  a single-target spell, or one whose targets are relational/paired (an
     *  exchange, "target player AND target creature"), where a whole-list re-check
     *  is correct. Requires validateTargets to accept a one-element list. */
    independentTargets?: boolean;
    /** Printed "can't be blocked" (Manifold Key's grant target) —
     *  also grantable via modifier grantKeywords (Manifold Key). */
    cantBeBlocked?: boolean;
    /** May not be castable for its printed cost: `payload.method` must name
     *  an alternateCosts entry ("as an additional cost … discard a card or
     *  pay 3 life" modeled as methods — Bitter Triumph). */
    requiresMethod?: boolean;
    /** MANDATORY additional cost components, applied whatever the method
     *  (CR 601.2f gathers them all). `life: 'X'` scales by payload.x
     *  (Toxic Deluge); everything else is ordinary MtgCostComponents. */
    additionalCost?: Omit<MtgCostComponents, 'life'> & { life?: number | 'X' };
    /** Escalate (CR 702.72): pay this cost ONCE PER MODE chosen beyond the
     *  first (the modes are the card's `optionalCosts.options`). Modeled as an
     *  MtgCostComponents multiplied by (chosenModes − 1) in computeCastCost —
     *  mana/discard/life escalate (Collective Brutality discards a card each). */
    escalate?: MtgCostComponents;
    // Printed keywords above are template booleans; GRANTED keywords come from
    // modifier behaviors' `grantKeywords`. Always read via hasKeyword(), never
    // the raw prop — a raw read misses grants.
    /** INSTANCE-only (never meaningful on a template): the player whose deck
     *  this card came from, stamped by onSetup at distribution (tokens stamp
     *  their creator). Immutable for the card's life — zone changes route by
     *  owner (a bounced creature returns to its OWNER's hand, CR 108.3).
     *  Deliberately a plain property, not an instance counter: counters are
     *  mutable runtime state, owner never changes. NEVER derive ownership from
     *  the hydration id format. */
    owner?: string;
    /** Pilot tokens: crews Vehicles as though its power were N greater
     *  (read by the tapCreatures payment kind). */
    crewBonus?: number;
    /** Token templates only: minted by effects, never present in decks. A token
     *  that finds itself anywhere but the battlefield ceases to exist — swept
     *  by the SBA in onStateSettled (CR 111.7 / 704.5d). */
    isToken?: boolean;
    /** This permanent enters the battlefield tapped — unconditional, self-only,
     *  hence DEF DATA consulted by `enterBattlefield` (the def-data-vs-
     *  disembodied-effect rule): conditional or externally-granted entry
     *  modifications are `kind: 'replacement'` effects instead. */
    entersTapped?: boolean;
    /** The card enters with a pending AS-ENTERS decision (Phantasmal Image's
     *  copy choice — a REPLACEMENT in paper, CR 614.13: the card never exists
     *  as its printed self). While the decision pends, creature SBAs skip the
     *  shell (else the 0/0 dies before the choice is answered — a phantom
     *  death + spurious death triggers). The resolution MUST stamp the
     *  instance counter `asEntersResolved: true` in EVERY arm — that re-arms
     *  the SBA (a declined 0/0 then dies normally). Behavior-flag pattern:
     *  printed def data, no entity-id hardcoding. */
    asEntersDecision?: boolean;
    /** Multi-target cast arity ("destroy up to X/two target …"). Enumerated
     *  cast offers stay SINGLES (the enumeration contract); this stamps
     *  `maxTargets` on them so the CLIENT can compose the real multi-target
     *  declaration (`'x'` = the cast's chosen X, resolved client-side from the
     *  payload it composes). validateTargets remains the authority; resolution
     *  enforces the count. Without the stamp the client staged exactly ONE
     *  target for every spell (dogfood batch 3: Pest Infestation X=2 allowed
     *  1 artifact). Undeclared = single-target (the overwhelming default). */
    targetArity?: { min?: number; max: number | 'x' | 'any' };
    /** "Artifacts and creatures your OPPONENTS control enter tapped"
     *  (Spider-Woman's Venom Blast). A static scanned by `enterBattlefield`
     *  across the OTHER players' battlefields — mirrors `manaProductionBonus`'s
     *  chokepoint-scan design rather than a replacement effect, which would
     *  conflate the entry tap with ordinary untapping (both set tapped→false).
     *  Only artifacts/creatures are affected; the entering permanent's
     *  controller must be an opponent of the static's controller. */
    opponentsPermanentsEnterTapped?: boolean;
    /** Fixed instance counters applied at entry (Baloth Prime's "enters with
     *  six stun counters"), the static analogue of tokens' `enterCounters`.
     *  Applied by enterBattlefield right after `entersTapped`. */
    entersWithCounters?: Record<string, number>;
    /** "Whenever you tap a <subtype>/creature for mana, add <add>" — a mana-
     *  PRODUCTION bonus this permanent grants its controller (Nissa's Forests
     *  add an extra {G}; Badgermole Cub's creatures add {G}). Applied by
     *  ACTIVATE_MANA_ABILITY after the base mana, into the same pool. Static, no trigger. */
    manaProductionBonus?: { whenSubtype?: string; whenCreature?: boolean; add: string };
    /** CONDITIONAL "enters tapped": evaluated by enterBattlefield against the
     *  pre-entry state (fastlands' "unless you control two or fewer other
     *  lands", Starting Town's turn count). Still def-hosted — a printed,
     *  self-only rule; effects that modify OTHER cards' entries are
     *  replacements. `entersTapped` (unconditional) wins if both present. */
    entersTappedIf?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        controllerId: string
    ) => boolean;
    /** Rule-changing static: while this permanent is on the battlefield, may
     *  veto another player's spell announcement (Teferi, Time Raveler's
     *  sorcery-speed lock; Jennifer Walters' your-turn lock). Return the
     *  rejection message or null. Consulted by the CAST_SPELL guard;
     *  silenced by abilitiesLost. */
    prohibitCast?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        casterId: string,
        card: MtgCardInstance
    ) => string | null;
    /** Rule-changing static: while this permanent is on the battlefield, may
     *  veto another player's ACTIVATE_ABILITY announcement (Grand Abolisher's
     *  your-turn lock on artifact/creature/enchantment abilities). Return the
     *  rejection message or null. Consulted by the ACTIVATE_ABILITY guard;
     *  silenced by abilitiesLost. Mana abilities are NOT consulted (divergence
     *  noted on the card). */
    prohibitActivate?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        actorId: string,
        source: MtgCardInstance
    ) => string | null;
    /** Elspeth, Storm Slayer: tokens created under your control are doubled
     *  (consulted by mintCreatureTokens — the token chokepoint). */
    doublesTokens?: boolean;
    /** Extra land-drop grants (Icetill Explorer: +1). Summed across your
     *  battlefield by landDropAllowance in the PLAY_LAND guard. */
    extraLandDrops?: number;
    /** Fastbond: "play any number of lands each of your turns" — an infinite
     *  land-drop allowance (short-circuits landDropAllowance). */
    unlimitedLandDrops?: boolean;
    /** Icetill Explorer / Mole Man: "you may play lands from your graveyard"
     *  — a static graveyard land-play permission (battlefield scan). */
    playLandsFromGraveyard?: boolean;
    /** The Wandering Emperor: loyalty abilities at instant speed while
     *  freshly arrived (summoning-sickness proxy). */
    loyaltyAtInstantSpeed?: boolean;
    /** Adventure face (Bonecrusher's Stomp): the card carries a method named
     *  'adventure' in alternateCosts; hooks branch on self.method /
     *  chosenMethod. An adventure-cast resolution EXILES the card with a
     *  standing permission to cast the creature face later (any turn). */
    adventure?: boolean;
    /** MDFC land back (Sink into Stupor's Soporific Springs): PLAY_LAND with
     *  payload.face 'back' transforms the card to this template, then plays
     *  it as a land. */
    backFace?: string;
    /** Marks a template as BEING a back face (Etching of Kumano, Revealing
     *  Eye): reachable only by transforming its front — never castable, never
     *  deckable (isDeckableMtgCard gates on it; cardKind stays 'card' so the
     *  oracle contract still applies). The `backFace` STRING above is the
     *  front-side pointer; this boolean is the back-side marker. */
    isBackFace?: boolean;
    /** Printed permission to cast this card FROM THE GRAVEYARD using the
     *  named casting method (flashback: destination exile; escape: normal
     *  destinations). The method itself is an ordinary alternateCosts entry —
     *  this field only grants the zone. */
    graveyardCasting?: { method: string; destination?: 'exile' };
    /** Madness (CR 702.35): a discard of this card is REPLACED by exile + a
     *  window choice to cast it for the madness method (an alternateCosts
     *  entry named 'madness') or drop it to the graveyard. Def-data
     *  interception in replaceAction — printed, self-only. */
    madness?: boolean;
    /** Delve (CR 702.66): payload.payment.exileFromGraveyard ids each pay
     *  for {1} of generic. */
    delve?: boolean;
    /** Convoke (CR 702.51): payload.payment.convoke is a list of { id, pays }
     *  — each tapped creature pays {1} (pays: '1') OR one pip of its own color
     *  (pays: 'W'|'U'|'B'|'R'|'G', requiring the creature to BE that color).
     *  Beyond delve/improvise (generic-only), convoke also removes COLORED /
     *  hybrid pips (Hogaak). */
    convoke?: boolean;
    /** "You can't spend mana to cast this spell" (Hogaak): the announced cost
     *  must be reduced to {0} by convoke/delve alone — the CAST guard rejects
     *  any nonempty residual (which would require mana). */
    cantSpendMana?: boolean;
    /** While this permanent is on the battlefield, its controller may cast
     *  nonland cards from their graveyard for [own mana cost + exile three
     *  others] — Underworld Breach's blanket escape (method 'breach'). */
    grantsGraveyardEscape?: boolean;
    /** Six: while this permanent is on the battlefield, DURING ITS CONTROLLER'S
     *  TURN nonland permanent cards in their graveyard have retrace (method
     *  'retrace' — own mana cost + discard a land). Checked in
     *  locateCastableCard alongside Wrenn's instant/sorcery retrace permission. */
    grantsRetracePermanents?: boolean;
    /** "Once during each of your turns, you may cast a permanent spell with mana
     *  value ≤ `maxManaValue` from your graveyard [at its normal cost]" — the
     *  generic once-per-turn graveyard-recast permission. Lurrus of the Dream-Den
     *  (`{method:'dreamden', maxManaValue:2}`) and Serra Paragon
     *  (`{method:'paragon', maxManaValue:3, playLand:true, rider:true}`) both fold
     *  into this one flag; a new card gets the mechanic with ZERO core edits. The
     *  once-per-turn latch rides THIS permanent as `activations_<method>` (the
     *  `activations_` prefix auto-resets at cleanup). Consulted generically by
     *  `availableGraveyardRecast` / `availableGraveyardRecasters` /
     *  `availableGraveyardLandRecaster` (locateCastableCard, graveyardCastMethods,
     *  PLAY_LAND) — never an entityId. `method` is the announced cast method
     *  string (persisted onto stack counters/deltas, so keep it stable). `playLand`
     *  also grants playing a land from the graveyard, sharing the same latch
     *  (PLAY_LAND's `viaParagon` branch). `rider` stamps the recast permanent so
     *  it gains Serra's "when put into a graveyard from the battlefield, exile it
     *  and you gain 2 life" as it enters (the `paragonRider` hook in
     *  enterBattlefield). */
    graveyardRecast?: { method: string; maxManaValue: number; playLand?: boolean; rider?: boolean };
    /** "You may play lands and cast spells from the top of your library; if you
     *  cast a spell this way, pay life equal to its mana value rather than its
     *  mana cost" — Bolas's Citadel (`{method:'citadel', costMode:'life'}`). A
     *  static permission consulted generically by `libraryTopCostMode` /
     *  `controlsLibraryTopCaster` (computeCastCost, locateCastableCard's 'citadel'
     *  method, PLAY_LAND's deck-top land branch) — never an entityId. `method` is
     *  the announced cast method (persisted, keep stable); `costMode:'life'` prices
     *  the cast as life equal to mana value. */
    castFromLibraryTop?: { method: string; costMode: 'life' };
    /** "You may spend mana as though it were mana of any color to activate abilities
     *  of [permanents whose current types include one of `sourceTypes`] you
     *  control" (Agatha's Soul Cauldron clause 1, `{sourceTypes:['creature']}`; its
     *  first client). A payment-flexibility permission: while you control a LIVE
     *  permanent (abilities not lost) carrying this flag, the ACTIVATE_ABILITY mana
     *  path rewrites every COLORED pip of the ability's cost to generic
     *  (`spendAsAnyColor` — one mana of any color pays either) when the ability's
     *  source is a permanent you control matching `sourceTypes`. Consulted
     *  generically by `spendAnyColorForAbility` (ACTIVATE_ABILITY guard + execute)
     *  via `getCardBehavior`, never an entityId. */
    anyColorForAbilities?: { sourceTypes: string[] };
    /** "Permanents you control [whose current types include every `recipientTypes`
     *  entry] with a `recipientCounter` counter on them have all activated abilities
     *  of all [cards whose printed types include every `donorTypes` entry] exiled
     *  with this permanent" (Agatha's Soul Cauldron clause 2, its first client:
     *  `{donorTypes:['creature'], recipientTypes:['creature'], recipientCounter:'plus1'}`).
     *  Cross-card ability GRAFT, resolution-time — NO stored effect row; the grant is
     *  recomputed from the exile pool + recipients each activation, so it's inert for
     *  every card lacking the flag. The DONOR pool is the distinct TEMPLATE ids of
     *  cards in any exile zone stamped `exiledWith` a LIVE flag-source you control
     *  (the `exiledWith:<sourceId>` counter ties a donor to the SPECIFIC granting
     *  object — a new copy doesn't inherit another's exiles) whose printed types
     *  cover `donorTypes`; a RECIPIENT is a permanent you control with `>0` of
     *  `recipientCounter` whose current types cover `recipientTypes`. Consulted
     *  generically by `activeGraftSources` / `graftDonorTemplates` / `isGraftRecipient`
     *  (ACTIVATE_ABILITY enumerate+guard, `manaOptionsFor`) via `getCardBehavior`,
     *  never an entityId. Mana abilities graft through `manaOptionsFor` as
     *  `graft_<donor>_<k>` keys; non-mana abilities ride an optional `grantedFrom`
     *  (donor template id) on the ACTIVATE_ABILITY payload, resolved against the
     *  donor's lifted template with the RECIPIENT staying the source. */
    graftsExiledAbilities?: { donorTypes: string[]; recipientTypes: string[]; recipientCounter: string };
    /** Keys into MTG_REPLACEMENTS registered as kind:'replacement' rows when
     *  this permanent enters (Dauthi Voidwalker) — anchored to the source, so
     *  the liveness sweep retires them with it. */
    replacements?: string[];
    /** Questing Beast: "can't be blocked by creatures with power N or less"
     *  — a power-gated block restriction checked in DECLARE_BLOCKERS. */
    cantBeBlockedByPowerLE?: number;
    /** "Can't block or be blocked by creatures without this subtype" (Wan Shi
     *  Tong's Spirits: subtype 'Spirit'). The `shadow` shape but keyed to a
     *  subtype and one-sided (a property of THIS creature, not a global
     *  partition): if this creature blocks, the attacker must have the subtype;
     *  if it's attacked, the blocker must. Read via effective (currentSubtypes)
     *  types on both sides. */
    blockRestrictSubtype?: string;
    /** Landwalk (Dwarven Grunt: 'Mountain'). "Can't be blocked as long as the
     *  defending player controls a [land subtype]." An ATTACKER-side evasion
     *  checked in DECLARE_BLOCKERS: if the defending player controls any
     *  permanent whose effective subtypes include this land type, the attacker
     *  can't be blocked (CR 702.13). */
    landwalkSubtype?: string;
    /** "This creature can block only creatures with [keyword]" (Brazen Borrower,
     *  Drone token: 'flying'). A BLOCKER-side restriction checked in
     *  DECLARE_BLOCKERS: this creature may only be declared as a blocker of an
     *  attacker that has the named keyword. */
    canBlockOnlyKeyword?: string;
    /** "Attacks each combat if able" (Anje's Ravager): DECLARE_ATTACKERS
     *  rejects declarations that omit an able must-attacker. (Passing combat
     *  without declaring at all is not blocked — a documented gap.) */
    mustAttack?: boolean;
    /** Daybound (CR 726 — Graveyard Trespasser): the day face. Entering
     *  while it's neither day nor night MAKES it day; entering at night it
     *  enters transformed to `night`; the untap sweep flips it when night
     *  falls. */
    daybound?: { night: string };
    /** Nightbound: the night face (back, non-deckable); flips to `day` when
     *  day breaks. */
    nightbound?: { day: string };
    /** "Blocks this turn if able" (Academic Dispute) — the mustAttack mirror:
     *  DECLARE_BLOCKERS rejects declarations that omit an able must-blocker
     *  while a legally-blockable attacker exists. Grantable as a keyword. */
    mustBlock?: boolean;
    /** Channel (activated from HAND, discarding this card — Boseiju/Otawara):
     *  dispatched via CHANNEL_CARD; cost may be dynamic (Otawara's legendary
     *  discount). The discard is a cost; the effect is a respondable ability
     *  on the stack. */
    channel?: {
        cost: string | ((state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, controllerId: string) => string);
        name?: string;
        validateTargets?: MtgCardDef['validateTargets'];
        resolveEffect?: MtgCardDef['resolveEffect'];
    };
    /** Prepare (MH3): this permanent enters the battlefield already prepared
     *  (the `prepared` instance counter set by enterBattlefield). Cards that
     *  become prepared conditionally do it from a trigger instead. */
    entersPrepared?: boolean;
    /** Plot (CR 702.164): pay `cost` and exile this card from hand as a
     *  sorcery-speed special action (PLOT_CARD); cast it FREE from exile on a
     *  later turn (the deferred-cast grant, cost ''). */
    plot?: { cost: string };
    /** Foretell (CR 702.143): during your turn pay `exileCost` ({2}) and exile
     *  this card from hand (FORETELL_CARD); cast it from exile on a later turn
     *  for `castCost` (its foretell cost). Face-down hiding is not modeled —
     *  the exiled card is visible (a redaction simplification). */
    foretell?: { exileCost: string; castCost: string };
    /** Prepare's back face: the spell a PREPARED permanent may cast a copy of
     *  (CAST_PREPARED_SPELL). `liftSpellFaces` hoists this to a standalone
     *  spell template `<cardId>_spell`; the copy is a token that resolves and
     *  ceases to exist. Supply it like an ordinary instant/sorcery card def
     *  (minus its own id — the lift assigns one). */
    spellFace?: Omit<MtgCardDef, 'id'>;
    /** "Doesn't untap during your untap step" (Basalt/Grim Monolith) —
     *  unconditional, self-only: def data consulted by the untap phase.
     *  Conditional untap-skipping ("… while you control X") would be a
     *  replacement effect instead. */
    skipsUntap?: boolean;
    /** Keys into `modifiers` auto-registered as SELF-targeting continuous
     *  effects when this creature enters the battlefield (printed static
     *  abilities like Tempest Djinn's +1/+0 per Island — permanent, unlike
     *  until-end-of-turn buffs). The liveness-zone sweep removes them when the
     *  creature leaves play; no isExpired hook needed. */
    staticAbilities?: string[];
    /** Modifier keys that are live WHILE THIS CARD IS IN A GRAVEYARD (Anger's
     *  "as long as this card is in your graveyard, creatures you control have
     *  haste"). The graveyard analogue of `staticAbilities`: onStateSettled
     *  add-if-missing registers each as an `aura: true, inherited: true`
     *  modifier anchored to this instance (so the liveness sweep keeps it while
     *  the card sits in the graveyard); the modifier's matchTarget gates its
     *  full live condition (graveyard residency + any other clause). */
    graveyardStatic?: string[];
    /**
     * Optional ADDITIONAL costs chosen at cast (kicker, offspring, spree
     * modes) — DECLARATIVE DATA, deliberately serializable: it survives
     * hydration onto instances and appears in the caster's playerView, so a
     * client builds the cast dialog without executing DSL code (decision
     * surfaces are data; hooks only enforce). The generic CAST_SPELL guard
     * enforces the whole shape — known keys, no duplicates, min/max chosen,
     * per-mode target counts — before any card hook runs.
     */
    optionalCosts?: {
        /** Must choose at least this many (spree: 1). Default 0. */
        min?: number;
        /** May choose at most this many (kicker: 1). Default unlimited. */
        max?: number;
        options: Record<string, {
            /** The additional mana cost of choosing this option. */
            cost: string;
            /** Display text for clients. */
            name?: string;
            /** Target counts THIS mode demands (payload.optionTargets[key]). */
            targets?: { min: number; max: number };
        }>;
    };
    /** Card-specific option SEMANTICS beyond the generic shape check (e.g. a
     *  spree mode's target must be a spell on the stack). */
    validateOptions?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        card: MtgCardInstance,
        casterId: string,
        options: string[],
        optionTargets: Record<string, string[]>
    ) => true | string;
    /** Repeated modal ("Choose N. You may choose the same mode more than once" —
     *  the Confluences). Distinct from `optionalCosts`: modes carry NO extra
     *  cost and repeats are allowed, so the choice is an index-parallel pair of
     *  arrays on the payload — `modes: string[]` (length `count`) and
     *  `modeTargets: (string|null)[]` (the target for each selection, null for
     *  untargeted modes). Persisted at cast (`modes`/`modeTargets` counters),
     *  read back by `chosenModes`/`chosenModeTargets`. Each targeted selection's
     *  id must also appear in the flat `targets` (so protection/ward/the fizzle
     *  rule see it); `validateTargets` supplies the flat union check. */
    modal?: {
        count: number;
        options: Record<string, { name: string; targeted?: boolean }>;
    };
    /** Card-specific modal SEMANTICS: per-selection target legality (mirrors
     *  validateOptions but index-parallel to allow repeats). */
    validateModal?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        card: MtgCardInstance,
        casterId: string,
        modes: string[],
        modeTargets: (string | null)[]
    ) => true | string;
    /** SELF cost reduction: how much GENERIC mana to shave when casting THIS
     *  card (Witchstalker Frenzy, Spell Stutter's Faerie clause). External
     *  reductions (Haughty Djinn) live on modifier behaviors instead. */
    reduceCost?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        card: MtgCardInstance,
        casterId: string
    ) => number;
    /** Abilities, defined INLINE on the card (like `triggers`/`modifiers`), keyed
     *  by a short name. At module init `liftInlineAbilities` compiles each entry
     *  into a standalone `type: 'ability'` template (id `<cardId>_<key>`) so the
     *  stack/RESOLVE machinery sees an ordinary template — authoring is inline,
     *  the runtime representation is unchanged. Activated entries are playable
     *  via ACTIVATE_ABILITY; `activated: false` entries are mint-only (used by
     *  trigger handles, e.g. prowess). */
    abilities?: Record<string, MtgAbilityDef>;
    /** Mid-resolution choices, defined INLINE on the card (same authoring model
     *  as `abilities`): at module init `liftInlineChoices` compiles each entry
     *  into a standalone `type: 'choice'` template (id `<cardId>_<key>`). A
     *  resolution posts one via `postChoice` when it hits a decision that could
     *  NOT be front-loaded into the initiating action's payload — see the
     *  criterion documented on SUBMIT_CHOICE. */
    choices?: Record<string, MtgChoiceDef>;
    /** Lifted ability template only: activating taps the source ({T}). */
    tapCost?: boolean;
    /** Lifted ability template only: extra activation legality beyond
     *  timing/cost ("Activate only if you have exactly seven cards in hand" —
     *  Library of Alexandria). */
    activationCondition?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        source: MtgCardInstance,
        controllerId: string
    ) => true | string;
    /** Lifted ability template only: activating SACRIFICES the source
     *  ("Sacrifice ~:" — fetchlands, Expedition Map). Paid at activation,
     *  before the ability hits the stack. */
    sacrificeSourceCost?: boolean;
    /** Exhaust (lifted): activate only once ever. */
    exhaust?: boolean;
    /** Waterbend help (lifted): payment.tapHelpers each pay {1} generic. */
    tapHelp?: boolean;
    /** "Return ~ to its owner's hand:" as an activation COST (Recurring
     *  Nightmare) — paid before the ability hits the stack. */
    returnSourceToHandCost?: boolean;
    /** Lifted ability template: may be activated from the GRAVEYARD (unearth,
     *  eternalize, Seasoned Pyromancer) — see MtgAbilityDef.activateFromGraveyard. */
    activateFromGraveyard?: boolean;
    /** Lifted ability template: activating exiles the source from the
     *  graveyard as a COST — see MtgAbilityDef.exileSourceFromGraveyard. */
    exileSourceFromGraveyard?: boolean;
    /** Lifted ability template only: non-mana activation cost components
     *  ("Sacrifice a land:", Zuran Orb) — validated/paid through
     *  MTG_PAYMENT_KINDS with choices from payload.payment, exactly like
     *  casting costs. */
    costComponents?: MtgCostComponents;
    /** Lifted ability template only: "Activate only once each turn." */
    oncePerTurn?: boolean;
    /** Lifted ability template only: the target COUNT is bound to X (Candelabra
     *  of Tawnos). See MtgAbilityDef.xTargets. */
    xTargets?: boolean;
    /** Lifted ability template only: "Activate only as a sorcery" — own turn,
     *  main phase, empty stack (Rockface Village's pump). */
    sorceryOnly?: boolean;
    /** Lifted LOYALTY ability (planeswalkers): the loyalty delta (+1, −2, −8).
     *  Implies sorcery timing and the one-loyalty-ability-per-permanent-per-turn
     *  latch (CR 606.3); minus costs demand sufficient loyalty (CR 606.5). */
    loyaltyCost?: number;
    /** Gatekeeper: may this card be cast right now? The universal checks (caster
     *  holds priority, card in hand, cost payable, targets legal) live in
     *  CAST_SPELL itself; this hook carries the *speed* rule and is inherited
     *  from the cardType prototype — sorcery timing = own turn + main phase +
     *  empty stack; instant timing = no extra restriction. A card overrides it to
     *  change its own speed (flash = an otherwise-sorcery-speed card supplying
     *  instant timing). Absent entirely (lands) → not castable at all. */
    validateCast?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        card: MtgCardInstance,
        casterId: string
    ) => true | string;
    /** Gatekeeper for a spell's chosen targets. Run at CAST time (choosing illegal
     *  targets is an illegal cast) and again at RESOLUTION time (targets that
     *  became illegal fizzle the spell — CR 608.2b). Target ids are strings so
     *  they can address entities, players, or stack objects alike.
     *  `self` identifies the acting object when the clause needs it ("untap
     *  ANOTHER target artifact"): `id` is the spell instance / stack object,
     *  `sourceId` the activating permanent (abilities only — at both
     *  ACTIVATE and resolution time). Optional 4th param: existing hooks
     *  simply ignore it. */
    validateTargets?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        targets: string[],
        casterId: string,
        self?: { id: string; sourceId?: string; method?: string }
    ) => true | string;
    /** Executor: the spell's effect, run when it RESOLVES off the stack (not when
     *  cast). Receives the targets persisted at cast time. */
    resolveEffect?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        instance: MtgCardInstance,
        controllerId: string,
        targets: string[]
    ) => GameAction[];
    /** Executor: the TERMINAL step of resolution — where the card physically goes
     *  once its effect has run. Absent → the default: instants/sorceries finish in
     *  their controller's graveyard. Permanent types (creature, and later
     *  artifact/enchantment) inherit a cardType hook that instead puts the card
     *  onto the battlefield with its instance counters initialized — "a permanent
     *  spell becomes a permanent" (CR 608.3a). */
    resolveSpell?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        instance: MtgCardInstance,
        controllerId: string,
        targets: string[]
    ) => GameAction[];
    /** Executor: the terminal step when the spell FIZZLES (all targets illegal).
     *  Absent → graveyard. Abilities override it: a fizzled ability ceases to
     *  exist, same as a resolved one. */
    resolveFizzle?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        instance: MtgCardInstance,
        controllerId: string,
        targets: string[]
    ) => GameAction[];
    /** Lifted choice template only — gatekeeper for a proposed answer to this
     *  pending choice (payability, well-formedness). Run by SUBMIT_CHOICE's guard. */
    validateAnswer?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        choice: MtgCardInstance,
        answer: unknown,
        chooserId: string
    ) => true | string;
    /** Lifted choice template only — the CONTINUATION of the interrupted
     *  resolution: consume the chooser's answer, emit the rest of the effect.
     *  Referenced by template key from the pending-choice entity, so state stays
     *  serializable (no closures — the GENERATE_RANDOM `then` lesson). */
    resolveChoice?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        choice: MtgCardInstance,
        answer: unknown,
        chooserId: string
    ) => GameAction[];
    /** Lifted choice template only — candidate `answer` payloads, surfaced to
     *  clients and bots as SUBMIT_CHOICE offers by the shared enumerate (see
     *  shared.ts). Pick-one spaces list every legal answer; a combinatorial
     *  space (scry partitions) returns a representative set or stays absent —
     *  clients compose those and validateAnswer remains the authority. */
    enumerateAnswers?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        choice: MtgCardInstance,
        chooserId: string
    ) => unknown[];
    /** Concurrent choice templates may be answered from anywhere in the
     *  pending queue (simultaneous decisions — see shared.ts). Default is
     *  strict FIFO, which MTG keeps: CR 103.5 announces in turn order. */
    concurrent?: boolean;
    /** Lifted choice template only — the INTERACTION SHAPE this choice's answer
     *  space takes, from the closed protocol vocabulary (@cardinal/protocol).
     *  INERT engine data (the engine ships declarations opaquely; only clients
     *  and conformance read it). Stamped at module init by `stampAnswerShapes`
     *  (answerShapes.ts): the ~60 composable/structural templates get a real
     *  shape from `MTG_ANSWER_SHAPES`, every other choice template defaults to
     *  `{ kind: 'enumerable' }` (the server enumerates its small answer space).
     *  A card may also author it inline on its `choices` entry. Presentation is
     *  NEVER declared — clients derive it from shape + candidate zones. */
    answerShape?: InteractionShape;
    /** DECISION-INFORMATION escape hatch (choice templates only). The law: a
     *  choice about hidden-zone cards must REVEAL them to the chooser and NAME
     *  them in its params so the conformance guard can assert every param entity
     *  id resolves in the chooser's own redacted view. A template that legitimately
     *  poses a decision over ids the chooser CANNOT see (none exist today) must
     *  DECLARE this opt-out with a human-readable justification — the guard then
     *  treats it as a KNOWN, REPORTED exception (`seat-playability.fuzz.test.ts`
     *  lists them) instead of a failure. Greppable by review; the law holds unless
     *  a template declares and justifies its exception here. */
    blindIds?: string;
    /** Death effect ("when this creature dies"), invoked directly by
     *  CREATURE_DIED — NOT a store-registered trigger, deliberately (the HS
     *  handleDeath precedent): a registered trigger's source is already in the
     *  graveyard when triggers fire, so the liveness zones would rightly skip
     *  it. Receives the PRE-move state — the battlefield as the creature last
     *  existed, i.e. last-known information (CR 603.10): Heartfire Hero deals
     *  damage equal to the power it died with, +1/+1 counters included. */
    handleDeath?: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        instance: MtgCardInstance
    ) => GameAction[];
    /** Continuous stat modifiers this card can register into `state.effects`,
     *  keyed by `Effect.key` — consumed by calculatePower/calculateToughness via
     *  the shared fold. `untilEndOfTurn` marks the buff for the cleanup sweep. */
    modifiers?: Record<string, {
        matchTarget?: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, source: MtgCardInstance, target: MtgCardInstance) => boolean;
        isExpired?: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, effect: Effect) => boolean;
        /** Stat hooks receive their own Effect row LAST — a magnitude-carrying
         *  effect (Toxic Deluge's -X/-X) reads `effect.counters`. */
        calculatePower?: (base: number, state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance, effect?: Effect) => number;
        calculateToughness?: (base: number, state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance, effect?: Effect) => number;
        /** CR 613 sublayer for the P/T hooks: '7a' characteristic-defining
         *  (goyfs, Haughty Djinn — ignores base), '7b' setting (creature-land
         *  animation), '7c' add/subtract (pumps — the DEFAULT). +1/+1
         *  counters apply after all of these (7d). The type hooks below are
         *  inherently layer 4. */
        layer?: '7a' | '7b' | '7c';
        /** Layer 4: add/remove card types while this applies (creature-land
         *  animation adds 'creature'). */
        modifyTypes?: (types: string[], state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance, effect?: Effect) => string[];
        /** Layer 4: add/remove subtypes (Urborg grants Swamp to every land). */
        modifySubtypes?: (subtypes: string[], state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance, effect?: Effect) => string[];
        /** Keywords this effect GRANTS its target(s) while it applies — consumed
         *  by hasKeyword(). Keys match the printed keyword prop names
         *  ('trample', 'hexproof', 'haste', 'doubleStrike', …). */
        grantKeywords?: string[];
        /** Ward granted while this applies (Lavaspur Boots' ward {1}) —
         *  collected by wardValues alongside printed ward. */
        grantWard?: number;
        /** Ward—Pay N LIFE granted while this applies (Hexing Squelcher's team
         *  "Other creatures you control have Ward—Pay 2 life") — posted by
         *  wardChallenges alongside printed wardLife. */
        grantWardLife?: number;
        /** Keywords this effect REMOVES while it applies (Shadowspear).
         *  Applied in layer-6 TIMESTAMP order against grants and
         *  "loses all abilities" (hasKeyword's fold, CR 613.7): the latest
         *  effect wins — a grant newer than the removal sticks. */
        removeKeywords?: string[];
        /** Registered WITHOUT a targetId by registerPrintedAbilities: an aura
         *  selects its beneficiaries via matchTarget (Monster Role: the
         *  creature it's attached to). */
        aura?: boolean;
        /** Keeps this modifier alive in a graveyard/exile (MTG_INHERITED_FIELDS)
         *  when its anchor sits there — a graveyard-resident static grant
         *  (Anger). The same flag the sweep reads for inherited triggers. */
        inherited?: boolean;
        /** EXTERNAL cost reduction (a continuous effect from a permanent, e.g.
         *  Haughty Djinn's discount): generic mana shaved off `card` when
         *  `casterId` casts it — 0 when not applicable. `effect` identifies the
         *  registered source; lifetime rides the ordinary modifier machinery
         *  (staticAbilities registration + liveness sweep). */
        reduceCost?: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, card: MtgCardInstance, casterId: string, effect: Effect) => number;
        untilEndOfTurn?: boolean;
    }>;
    /** Declarative triggered abilities, auto-registered when this creature enters
     *  the battlefield (see the creature cardType's resolveSpell) and fired by
     *  `fireTriggers` from onStateSettled. A handle that should be respondable
     *  places an ability pseudo-entity on the STACK rather than applying its
     *  effect directly — triggered abilities use the stack (CR 603.3). */
    triggers?: Record<string, {
        on?: string | string[];
        /** Human label for the trigger-ORDER prompt (CR 603.3b), so a player
         *  ordering two of one source's simultaneous triggers can tell them
         *  apart ("Endurance — return a graveyard…" vs "…sacrifice this
         *  creature"). Optional: unlabelled triggers fall back to a humanised
         *  key. Presentation only — the engine never reads it. */
        label?: string;
        /** Stays live (and firing) while its source sits in an inherited zone
         *  (exile/graveyard) — Flickerwisp's delayed return, future
         *  graveyard-resident triggers. See EffectLifecycleOptions. */
        inherited?: boolean;
        /** Declared for key-addressability but NEVER auto-registered at
         *  entry: an effect registers it dynamically onto its own anchor
         *  (Sneak Attack's doom on the sneaked creature). */
        dynamicOnly?: boolean;
        /** `effect` is THE FIRING'S OWN row — load-bearing for player-anchored
         *  delayed triggers where two rows share the player anchor and a
         *  `.find(sourceInstanceId === self.id)` would grab the first for both
         *  (Mana Drain, Voice of Victory; spec §4.1a). */
        handle?: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, self: MtgCardInstance, action: GameAction, index: number, effect: Effect) => GameAction[];
        isExpired?: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, effect: Effect) => boolean;
        /** The look-back rule (CR 603.10a): fire even from a non-live zone for
         *  the one settle pass covering the batch that killed the source —
         *  dies-triggers observe their own death (Blood Artist, Doomed
         *  Traveler). The sweep still removes the effect in that same pass. */
        looksBack?: boolean;
        /** The "one or more" rule (CR 603.2a): fire ONCE per batch of matching
         *  events, not once per event. `handle` gets the first matching action
         *  with `payload.coalescedCount` (how many) and `payload.coalescedActions`
         *  (the whole matched set, for per-item conditions) injected. Wan Shi Tong
         *  (two Spirits), Moonshadow (remove a counter), Marauding Mako / Inti
         *  (that many / exile top). */
        coalesceBatch?: boolean;
    }>;
    /** Roll follow-ups that live ON the card instead of the core action
     *  registry. THE SEAM: `GENERATE_RANDOM.then` enqueues its follow-up by
     *  ACTION TYPE through the engine queue, and every queued type must be
     *  registered in `dsl.gameActions` — which historically forced
     *  card-specific continuations (CRABOMINATION_EXILE) up into core. Instead
     *  a card points its `then` at the generic `CARD_CONTINUATION` trampoline
     *  carrying `{templateId, key, ...params}`; the trampoline looks this def up
     *  and invokes `continuations[key](state, action)`, with the engine-injected
     *  roll on `action.payload._random`. Build the `then` via
     *  `cardContinuation(templateId, key, params)` (utils.ts). A missing key is
     *  a bug (the trampoline throws). New roll-follow-up clients go HERE, never
     *  in a new registry action. */
    continuations?: Record<string, (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, action: GameAction) => GameAction[]>;
    /** Mutable runtime state — initialized when the card enters the battlefield/stack. */
    counters?: MtgInstanceCounters;
}

/** An ability as authored inline on its card. `liftInlineAbilities` compiles it
 *  into a `type: 'ability'` card template at module init. */
export interface MtgAbilityDef {
    /** Display name; defaults to "<Card name>: <key>". */
    name?: string;
    /** Oracle text for display on the minted stack object (client-facing). */
    text?: string;
    /** Activation mana cost (e.g. '3U'). Omit for free/triggered abilities. */
    manaCost?: string;
    /** Activating requires tapping the source ({T} in the cost). */
    tapCost?: boolean;
    /** Non-mana activation cost components — see MtgCardDef.costComponents. */
    costComponents?: MtgCostComponents;
    /** Activating sacrifices the source — see MtgCardDef.sacrificeSourceCost. */
    sacrificeSourceCost?: boolean;
    /** Activating returns the source to its owner's hand (a COST — Recurring
     *  Nightmare); see MtgCardDef.returnSourceToHandCost. */
    returnSourceToHandCost?: boolean;
    /** This ability may be activated while its source sits in the GRAVEYARD
     *  (unearth, eternalize, Seasoned Pyromancer's token ability) — the
     *  ACTIVATE_ABILITY guard's zone check opts in only for these. */
    activateFromGraveyard?: boolean;
    /** Activating exiles the source FROM THE GRAVEYARD (a COST — eternalize /
     *  Seasoned Pyromancer). Paid at activation, before the ability resolves. */
    exileSourceFromGraveyard?: boolean;
    /** Waterbend-style help (Aang's Iceberg): payment.tapHelpers taps your
     *  untapped artifacts/creatures, each paying {1} of this ability's
     *  generic cost. */
    tapHelp?: boolean;
    /** Exhaust (Loot): activate only once EVER — latched by the
     *  `exhausted_<key>` instance counter, which nothing resets. */
    exhaust?: boolean;
    /** "Activate only once each turn." */
    oncePerTurn?: boolean;
    /** The ability's target COUNT is bound to X — the announced `payload.x`
     *  must equal the number of targets (Candelabra of Tawnos: "{X}, {T}:
     *  Untap X target lands"). Only meaningful with an X pip in `manaCost`;
     *  the per-target legality stays in `validateTargets` (count-agnostic, so
     *  resolution re-validation — which has no x — still fizzles correctly
     *  when a chosen target becomes illegal). */
    xTargets?: boolean;
    /** "Activate only as a sorcery." */
    sorceryOnly?: boolean;
    /** Loyalty ability delta (planeswalkers) — see MtgCardDef.loyaltyCost. */
    loyaltyCost?: number;
    /** Extra activation legality — see MtgCardDef.activationCondition. */
    activationCondition?: MtgCardDef['activationCondition'];
    /** false → not player-activatable; the ability exists only to be minted onto
     *  the stack by a trigger handle (a triggered ability, e.g. prowess). */
    activated?: boolean;
    validateTargets?: MtgCardDef['validateTargets'];
    /** Ability-level multi-target arity (Goblin Welder's "target artifact AND
     *  target artifact card" = {min:2, max:2}). Same contract as the card-level
     *  field: enumerated ACTIVATE_ABILITY offers stay SINGLES, stamped with
     *  min/maxTargets so the client composes the full declaration. Without it a
     *  2-target ability is UNDRIVABLE (the client stages one; the guard rejects)
     *  — the Pest Infestation disease on the ability axis (retrospective G2). */
    targetArity?: { min?: number; max: number | 'x' | 'any' };
    resolveEffect?: MtgCardDef['resolveEffect'];
}

/** A mid-resolution choice as authored inline on its card. `liftInlineChoices`
 *  compiles it into a `type: 'choice'` card template at module init. */
export interface MtgChoiceDef {
    /** Display name — doubles as the "waiting for …" freeze message. */
    name?: string;
    /** Oracle text for display (client-facing). */
    text?: string;
    validateAnswer?: MtgCardDef['validateAnswer'];
    enumerateAnswers?: MtgCardDef['enumerateAnswers'];
    resolveChoice: NonNullable<MtgCardDef['resolveChoice']>;
    /** This choice picks MTG *targets* (the stamp-family aim pattern —
     *  resolveChoice calls stampTriggerTargets). liftInlineChoices layers the
     *  universal CR 115 restrictions (shroud/hexproof/protection —
     *  targetingRestrictionError) over validateAnswer's `target`/`targets`
     *  ids, so a shrouded creature is rejected AT CHOICE TIME instead of
     *  fizzling silently at resolution (dogfood batch 10: Bristly Bill wearing
     *  his own Lightning Greaves). Enforced by the stamp-family targeting lint. */
    targeted?: boolean;
    /** Optional inline interaction-shape declaration — usually left to the
     *  central `MTG_ANSWER_SHAPES` table, but a card may author it here. */
    answerShape?: MtgCardDef['answerShape'];
}

/**
 * The non-mana cost vocabulary. Each present key names one entry in
 * MTG_PAYMENT_KINDS (utils.ts) — the registry validates the caster's concrete
 * choices (`payload.payment`) and emits the payment actions, GA-Floating-
 * Memory-shaped: the whole plan is validated by the guard BEFORE anything is
 * paid, and the execute pays these components FIRST, then mana.
 * A new kind of resource = a new key here + one registry entry, never a
 * conditional in CAST_SPELL/ACTIVATE_ABILITY.
 */
export interface MtgCostComponents {
    /** Mana component (same notation as manaCost). */
    mana?: string;
    /** Pay N life (CR 119.4: requires life ≥ N). */
    life?: number;
    /** Exile `count` cards from your hand matching `colors` (pitch costs).
     *  Chosen ids ride payload.payment.exileFromHand. */
    exileFromHand?: { colors?: string[]; count: number };
    /** Discard `count` cards from your hand matching `type` (Bitter Triumph;
     *  Survival's "discard a creature card") — routed through the semantic
     *  DISCARD_CARD event. Chosen ids ride payload.payment.discard. */
    discard?: { count: number; type?: string };
    /** Sacrifice `count` controlled permanents matching subtype/type/colors.
     *  Chosen ids ride payload.payment.sacrifice. `other:true` excludes the
     *  ability's own source ("Sacrifice ANOTHER artifact"); the activation
     *  boundary injects `sourceId`. */
    sacrifice?: { subtype?: string; type?: string; typeAnyOf?: string[]; colors?: string[]; nontoken?: boolean; nonland?: boolean; other?: boolean; count: number };
    /** Return `count` controlled permanents matching subtype to their
     *  OWNERS' hands (Daze, Gush). Chosen ids ride payload.payment.returnToHand. */
    returnToHand?: { subtype?: string; count: number };
    /** Exile `count` OTHER cards from your graveyard (escape, Breach).
     *  Chosen ids ride payload.payment.exileFromGraveyard. */
    exileFromGraveyard?: { count: number; min?: boolean; minTypes?: number };
    /** Collect evidence N (CR 701.61): exile cards from your graveyard with
     *  total mana value `value` or greater. Chosen ids ride
     *  payload.payment.collectEvidence. */
    collectEvidence?: { value: number };
    /** Remove counters from the ability's own source ("Remove a charge
     *  counter from ~:" — Umezawa's Jitte). */
    removeSourceCounter?: { counterKey: string; count: number; sourceId?: string };
    /** Crew: tap your untapped creatures totalling `totalPower`+ (Vehicles;
     *  a Pilot's crewBonus counts). Chosen ids ride payload.payment.tapCreatures. */
    tapCreatures?: { totalPower: number };
    /** Tap `count` untapped permanents you control matching `subtype` (Otharri's
     *  "Tap an untapped Rebel you control"). Chosen ids ride
     *  payload.payment.tapPermanents. */
    tapPermanents?: { subtype?: string; types?: string[]; count: number };
    /** "Remove N +1/+1 counters from among creatures you control" (Hopeful
     *  Initiate) — payment is a creature-id list of length N, repeats legal. */
    removePlus1Among?: { count: number };
}

/** The caster's concrete payment choices, front-loaded on the CAST_SPELL /
 *  ACTIVATE_ABILITY payload (the announcement criterion: the caster knows
 *  them when casting). */
export interface MtgPaymentChoices {
    exileFromHand?: string[];
    discard?: string[];
    exileFromGraveyard?: string[];
    collectEvidence?: string[];
    tapCreatures?: string[];
    tapPermanents?: string[];
    sacrifice?: string[];
    returnToHand?: string[];
    /** How many phyrexian pips are paid with 2 life each (rest paid as mana). */
    phyrexianLife?: number;
}

export interface MtgEntityDef {
    id: string;
}

export type MtgCardInstance = HydratedEntity<MtgCardDef>;
export type MtgEntityInstance = HydratedEntity<MtgEntityDef>;

/** The template id `liftInlineAbilities` assigns to a card's inline ability. */
export function abilityTemplateId(cardId: string, abilityKey: string): string {
    return `${cardId}_${abilityKey}`;
}

/** The template id `liftInlineChoices` assigns to a card's inline choice.
 *  (Same namespace as abilities — the lifts throw on a collision.) */
export function choiceTemplateId(cardId: string, choiceKey: string): string {
    return `${cardId}_${choiceKey}`;
}

/** The template id `liftSpellFaces` assigns to a prepare card's `spellFace`
 *  (the back-face spell a prepared permanent may cast a copy of). Shares the
 *  ability/choice namespace — the lift throws on a collision. */
export function preparedSpellTemplateId(cardId: string): string {
    return `${cardId}_spell`;
}

// ─── Derived type classification ─────────────────────────────────────────────
// Implicit classifications ("permanent", "spell", "non-permanent") are DERIVED
// from the primary type, never stored on cards — stored derivations drift.

/** Card types whose spells resolve into permanents on the battlefield. */
export const PERMANENT_TYPES = new Set(['creature', 'land', 'artifact', 'enchantment', 'planeswalker', 'battle']);

export function isPermanentType(type: string): boolean {
    return PERMANENT_TYPES.has(type);
}

/** Does this (merged) definition carry the given card type? THE way to ask
 *  rules questions — never compare `types[0]`, which only encodes behavioral
 *  primacy for the prototype merge. */
export function hasCardType(def: MtgCardDef, type: string): boolean {
    return def.types.includes(type);
}

/** Is this definition a permanent (resolves to / lives on the battlefield)? */
export function isPermanent(def: MtgCardDef): boolean {
    return def.types.some(isPermanentType);
}

/** The behaviorally-primary card type (drives display frames and the default
 *  resolution behavior). For rules predicates use `hasCardType` instead. */
export function primaryType(def: MtgCardDef): string {
    return def.types[0] ?? '';
}

/** THE card-vs-entity classification chokepoint — DERIVED, never stored.
 *  'card'   a real Magic card (has a Scryfall printing, may appear in decks);
 *  'token'  a battlefield object that is not a card (CR 108.2, 111);
 *  'system' an engine pseudo-entity — lifted choice/ability templates,
 *           emblems (CR 114 — not cards, not tokens), search/trigger shells.
 *  Deck legality (isDeckableMtgCard), the oracle-file contract, ingest triage,
 *  and client framing all ask THIS function; never re-derive from
 *  types/isToken at a call site (scattered copies drift — the disease this
 *  cures, same as hasCardType for "is it a creature?"). */
export function cardKind(def: MtgCardDef): 'card' | 'token' | 'system' {
    if (hasCardType(def, 'choice') || hasCardType(def, 'ability') || hasCardType(def, 'emblem')) return 'system';
    if (def.isToken === true) return 'token';
    return 'card';
}

// ─── Counter & Field Types ───────────────────────────────────────────────────

export interface MtgCounters {
    health: Record<string, number>;
    poison: Record<string, number>;
    priority: string | null;
    /** Each player's mana pool, encoded as a string of color chars (e.g. 'UUR').
     *  Pools empty as the game moves between steps/phases (see `emptyManaPools`). */
    floating_mana: Record<string, string>;
    /** RESTRICTED mana: spendable only on creature spells (Rockface Village's
     *  second ability). Spent FIRST when paying a creature spell (strictly
     *  optimal, so the deterministic-payment simplification stays honest);
     *  emptied with the main pool. Generalize to a keyed record when a SECOND
     *  restriction kind appears — not before. */
    floating_mana_restricted: Record<string, string>;
    /** Cavern of Souls' typed pool: comma-joined `Type:symbols` entries
     *  (e.g. "Human:UB,Goblin:R"). Spendable only on a creature spell of the
     *  named type; any spend stamps cantBeCountered on the spell. Emptied by
     *  the step-boundary sweep with the other pools. */
    floating_mana_typed: Record<string, string>;
    /** Artifact-spells-only mana (Mishra's Workshop) — the second keyed
     *  restricted pool; payPools drains applicable pools most-restricted
     *  first. */
    floating_mana_artifact: Record<string, string>;
    /** Legendary-spells-only mana (Delighted Halfling) — the third keyed
     *  restricted pool. Any spend of it on a legendary spell also stamps that
     *  spell `cantBeCountered`. */
    floating_mana_legendary: Record<string, string>;
    /** Firebending's combat-persistent mana: a per-letter FLOOR that step
     *  boundaries inside combat retain in `floating_mana` ("you don't lose
     *  this mana as steps and phases end"); cleared when combat ends. */
    floating_mana_combat: Record<string, string>;
    /** Arena of Glory's haste-rider mana: pays for anything, but any spend of
     *  it on a creature spell makes that creature enter with haste until end
     *  of turn. Spent before the general pool; emptied like the restricted
     *  pools as steps/phases end. */
    floating_mana_haste: Record<string, string>;
    /** Pending extra turns (Time Walk): resolveTurn keeps the same active
     *  player while positive; the untap step consumes one per turn. */
    extra_turns: Record<string, number>;
    /** Pending extra combat phases (Fear of Missing Out): combat_end routes
     *  back to combat_start while positive; combat_start consumes one as the
     *  extra combat begins (untap resets any unconsumed remainder). */
    extra_combats: Record<string, number>;
    /** Re-entry latch for the extra-combat reroute: combat_end.onExit sets it
     *  when it is about to reroute to combat_start (an extra combat pending),
     *  and combat_start debits + clears it on that re-entry. Tying the debit to
     *  the reroute (not to combat entry) is what lets an extra combat GRANTED
     *  before combat survive its first combat instead of being eaten at entry. */
    combat_reentry: boolean;
    /** Revolt's memory: permanents that left the battlefield under this
     *  player's control this turn (LEFT_BATTLEFIELD bumps; untap resets). */
    permanents_left_this_turn: Record<string, number>;
    /** The monarch (or '' before anyone claims the crown): draws at their
     *  own end step; combat damage to a player crowns the dealer's
     *  controller. */
    monarch: string;
    consecutive_passes: number;
    /** Day/Night (CR 726): '' (neither, the opening state), 'day', or
     *  'night'. Set by the enterBattlefield chokepoint (first daybound
     *  permanent → day) and the untap-step evaluation (CR 726.2, reading
     *  spells_cast_by_last_active); dayNightSweep transforms every
     *  daybound/nightbound permanent on a flip. */
    day_night: string;
    /** The spells the departing active player cast on their own turn —
     *  stamped at CLEANUP (the chokepoint), read by the next untap's
     *  CR 726.2 day/night evaluation (extra turns keep this honest where
     *  "the other player" would lie). */
    spells_cast_by_last_active: number;
    /** "End the turn" (CR 728 — Ultima): when true, every step's shouldAdvance
     *  fast-forwards (no priority, no turn-based combat choices) until CLEANUP,
     *  whose onEnter resets it — the central-chokepoint reset (state law). */
    end_turn_requested: boolean;
    /** Lands played this turn (the one-land-per-turn rule). Reset at untap. */
    lands_played_this_turn: Record<string, number>;
    /** Latched when a player attempted to draw from an empty library — the
     *  next SBA sweep makes them lose (CR 120.3 / 704.5c). */
    decked: Record<string, boolean>;
    /** Latched TRUE when the first-strike combat damage step actually ran
     *  (strikers were in combat at entry): the step then completes under
     *  normal step-end rules even if every striker died mid-step — without
     *  the latch, the shouldAdvance shortcut would skip the response window
     *  AND the stack-empty check the moment strikers vanished. Reset when
     *  the regular damage step begins. */
    first_strike_combat: boolean;
    /** "Can't gain life for the rest of the game" (Screaming Nemesis).
     *  DORMANT: no life-gain effect exists in the pool yet; any future one
     *  must consult this flag before adding health. */
    cant_gain_life: Record<string, boolean>;
    /** Spells cast by each player this turn (Cori-Steel Cutter's flurry
     *  reads "your second spell" at fire time — casts are serial, so the
     *  counter is exact). Reset at untap. */
    spells_cast_this_turn: Record<string, number>;
    /** Creature spells cast this turn (Vengevine's "second creature spell"). */
    creature_spells_cast_this_turn: Record<string, number>;
    /** "When you next cast a creature spell this turn, it enters with an
     *  additional +1/+1 counter" stamps (Kumano ch. II / Etching). Consumed in
     *  FULL by the next stack-origin creature entry; cleanup zeroes it. */
    pending_creature_entry_counters: Record<string, number>;
    /** Never resets — "the first spell you've cast this game" (Once Upon a
     *  Time). */
    spells_cast_this_game: Record<string, number>;
    /** Life gained this turn (Ocelot Pride) — gainLife bumps, untap resets. */
    life_gained_this_turn: Record<string, number>;
    /** Life lost this turn (Kaito's "draw a card for each opponent who lost
     *  life this turn") — the health-decrease chokepoint bumps by the amount
     *  lost; untap resets. Damage IS life loss (CR 118.2/119.3). */
    life_lost_this_turn: Record<string, number>;
    /** The city's blessing (ascend) — latched forever once you control ten
     *  or more permanents. */
    city_blessing: Record<string, boolean>;
    /** Creatures that have ATTACKED at any point this turn (Witchstalker
     *  Frenzy's cost reduction counts attackers even after they die or combat
     *  ends). Incremented at DECLARE_ATTACKERS; reset at untap. */
    creatures_attacked_this_turn: number;
    /** Attackers declared THIS COMBAT (Kytheon's "it and at least two other
     *  creatures attacked this combat" is HISTORY — an attacker that died to
     *  a blocker still counts, which live `attacking` flags at end of combat
     *  miss). Reset at combat_start onEnter (each combat is its own window —
     *  extra combats must not bleed) and defensively at untap. */
    creatures_attacked_this_combat: number;
    /** "Damage can't be prevented this turn" (Stomp, Impractical Joke): the
     *  turn number during which damage prevention (protection) is switched off.
     *  Self-expiring — the damage path compares it to the current turn, like an
     *  impulse window; 0 (the default) never matches a real turn. Optional so
     *  synthetic test states need not set it (the path reads it as `?? 0`). */
    damage_prevention_off_turn?: number;
    /** Energy counters ({E}) — a player resource, spent by effects that name
     *  it (Galvanic Discharge). Never expires. */
    energy: Record<string, number>;
    experience: Record<string, number>;
    /** Cards actually drawn by each player during the CURRENT turn (any
     *  player's turn) — read by "draws their second card each turn" triggers
     *  (Faerie Mastermind). Reset for everyone at untap. */
    cards_drawn_this_turn: Record<string, number>;
    /** Cards that LEFT each player's graveyard this turn (Gau's end-step
     *  payoff). Incremented at the replaceAction graveyard-LEAVE chokepoint
     *  (a MOVE_ENTITY whose source field is a graveyard), reset each turn. */
    cards_left_graveyard_this_turn: Record<string, number>;
    /** London mulligans taken (CR 103.5): each KEEP after N > 0 mulligans owes
     *  N cards to the bottom of the library. */
    mulligans_taken: Record<string, number>;
    /** Latched by the SBA sweep once a player is at 0 or less life; freezes play. */
    game_over: boolean;
    /** Winning playerId, 'draw', or '' while ongoing. */
    winner: string;
    /** Monotonic id source: ability stack-objects and effect instanceIds are
     *  minted from it (never reused — the HS lesson: never mint from store length). */
    entity_seq: number;
}

export interface MtgFields {
    deck: Record<string, MtgCardInstance[]>;
    hand: Record<string, MtgCardInstance[]>;
    graveyard: Record<string, MtgCardInstance[]>;
    exile: Record<string, MtgCardInstance[]>;
    /** The command zone (CR 408) where Emblems, Commanders, and Plane cards reside. */
    command: Record<string, MtgCardInstance[]>;
    /** Per-player battlefield partitions. MTG's battlefield is conceptually shared,
     *  but partitioning by controller is what makes ownership/untap/attack checks
     *  expressible with the engine's per-player field primitive. */
    battlefield: Record<string, MtgCardInstance[]>;
    /** THE STACK — an ordered, global zone. Deliberately just a field: casting is
     *  a MOVE_ENTITY onto it, resolving is a pop off it (Phase B). The stack is a
     *  DSL design pattern, not an engine concept. (Ability stack-objects that
     *  resolve or fizzle CEASE TO EXIST — deleted via the REMOVE_ENTITY engine
     *  primitive, not parked in a junk zone.) */
    stack: MtgCardInstance[];
    /** Mid-resolution choices awaiting a player's answer. The HEAD is the active
     *  one; while any is pending the game is frozen for everyone except its
     *  chooser (SUBMIT_CHOICE + mana abilities). A choice pseudo-entity is
     *  placed here by `postChoice` and ceases to exist (REMOVE_ENTITY) when
     *  answered — the reified continuation of an interrupted resolution. */
    pending_choices: MtgCardInstance[];
}

