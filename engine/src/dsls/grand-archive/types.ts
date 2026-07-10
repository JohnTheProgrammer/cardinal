import { GameState, GameAction, HydratedEntity } from '../../engine/types.js';
import type { InteractionShape } from '@cardinal/protocol';

// ─── Grand Archive DSL types ───────────────────────────────────────────────────
//
// Rules-of-play source of truth: docs/ga-rules-verified.md (verified against the
// official CR). Card-text source of truth: docs/ga-oracle-texts.md. GA has NO
// mana — costs are paid in cards (reserve = chosen hand→memory face-down; memory
// = random banish from memory + optional Floating-Memory graveyard substitution).
// The champion is a permanent on the field tracking accumulated DAMAGE against a
// static LIFE stat (death at damage ≥ life); there is no player life total.

export type GACardType =
    | 'champion'
    | 'ally'
    | 'action'
    | 'attack'
    | 'regalia'
    | 'choice'
    /** A triggered ability on the Effects Stack — a transient object minted when a
     *  trigger fires (carrying its serialized effect), resolved one-at-a-time by the
     *  stack (the sequencing barrier), then ceasing to exist. */
    | 'ability';

/** Printed speed of an ACTION card: FAST (instant-like) or SLOW (sorcery-like). */
export type GASpeed = 'fast' | 'slow';

// Hook signatures are threaded with the concrete GA state generics. GACardDef
// references GameState<…GACardDef…>, a benign self-reference TS resolves fine.
type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;

/** A triggered ability on a card def. The `[hook]` index signature keeps this
 *  assignable to the shared effect machinery's EffectBehavior shape (which the
 *  sweep/fire consumers require). */
export interface GATriggerDef {
    /** Action type(s) to react to; omit to see every recent action. */
    on?: string | string[];
    /** The effect: runs once per matching action (`index` disambiguates minted
     *  ids when one batch fires it repeatedly). */
    handle?: (state: GAState, self: GACardInstance, action: GameAction, index: number) => GameAction[];
    isExpired?: (state: GAState, effect: unknown) => boolean;
    /** Fire from a non-live zone for the batch that removed the source (the
     *  look-back rule; e.g. an ally's On Death). */
    looksBack?: boolean;
    [hook: string]: unknown;
}

/** A continuous modifier on a card def (stat/keyword folds addressed by hook name). */
export interface GAModifierDef {
    isExpired?: (state: GAState, effect: unknown) => boolean;
    /** Aura applicability (no targetId): does this modifier apply to `target`? */
    matchTarget?: (state: GAState, source: GACardInstance, target: GACardInstance) => boolean;
    [hook: string]: unknown;
}

/** A regalia's activated ability ("Banish this regalia: draw a card", etc.),
 *  driven by ACTIVATE_REGALIA. Costs are paid on activation; the effect is minted
 *  onto the Effects Stack. (Wave 2a covers the banish-cost baubles; rest/enlighten
 *  costs and targeting extend this in Wave 2d.) */
export interface GAActivatedAbility {
    /** 'slow' gates to sorcery speed (your Main, empty stack, no combat); default instant. */
    speed?: GASpeed;
    /** Cost: banish this regalia. */
    banishSelf?: boolean;
    /** Cost: rest this regalia (must be awake). */
    rest?: boolean;
    /** Cost: remove N enlighten counters from your champion. */
    enlightenCost?: number;
    /** Cost: remove N durability counters from this weapon (Clarent). */
    durabilityCost?: number;
    /** Activation restriction beyond the costs (returns true or a rejection reason). */
    condition?: (state: GAState, self: GACardInstance, actor: string) => true | string;
    /** Legal-target test if the ability targets (the target rides `payload.target`). */
    targets?: (state: GAState, target: unknown, self: GACardInstance, actor: string) => true | string;
    /** The ability's effect actions, minted onto the Effects Stack (computed at
     *  activation, once the costs above are paid). `target` is the chosen target id. */
    effect: (state: GAState, self: GACardInstance, actor: string, target?: string) => GameAction[];
}

export interface GACardDef {
    id: string;
    name?: string;
    type: GACardType;
    /** WIND / FIRE / ARCANE / CRUX / WATER / NORM / SPIRIT. */
    element?: string;
    /** WARRIOR, MAGE, CLERIC, GUARDIAN, RANGER, TAMER, SPIRIT, … */
    classes?: string[];
    subtypes?: string[];
    /** Champion lineage key ('lorraine', 'rai', 'spirit') — leveling stays in-lineage. */
    lineage?: string;
    /** Champion / ally LIFE stat (static; champions die at damage ≥ life). */
    life?: number;
    /** Champion level (LV 0 spirit … LV 3). */
    level?: number;
    /** Ally / attack / weapon POWER. */
    power?: number;
    /** Weapon durability (breaks at 0). */
    durability?: number;
    /** Memory cost (mem N) — paid by banishing N random cards from memory. */
    memoryCost?: number;
    /** Reserve cost (res N) — paid by moving N chosen cards hand→memory face-down. */
    reserveCost?: number;
    speed?: GASpeed;
    /** Floating Memory keyword: may be banished from the graveyard to pay 1 of a
     *  memory cost. Set by cards that print it (Wave 1+); gates that substitution. */
    floatingMemory?: boolean;
    /** Flat "costs N less to activate" reserve reduction. No printed card carries
     *  this unconditionally today — it exists as a base field so [Class Bonus] can
     *  grant it via `classBonus` (Fireball −2, Focused Flames −1). */
    costReduction?: number;
    /** A state-conditional reserve reduction (Infusion −2 if your champion dealt
     *  combat damage this turn; Inspiring Call −2 if your champion attacked this turn).
     *  Returns how much less this costs right now. */
    conditionalCostReduction?: (state: GAState, actor: string) => number;
    /** Efficiency keyword: "costs LV less to activate" (LV = the actor's champion's
     *  current level). Unconditional form (Purge in Flames, Arcane Blast). */
    efficiency?: boolean;
    /** Static rule (Mana Limiter): while its controller has this on the field, they
     *  can't remove enlighten counters from their champion to pay costs — gating the
     *  enlighten-cost ability paths (ACTIVATE_ENLIGHTEN, enlightenCost regalia). */
    blocksEnlightenPayment?: boolean;
    /** Intercept keyword: an awake ally may redirect an attack on your champion to
     *  itself. Gates the intercept redirect choice (unconditional form). */
    intercept?: boolean;
    /** [Class Bonus] — properties granted only while the relevant player's champion
     *  shares a class with this card (championClassMatches). Resolved live at each
     *  read site by effectiveBehavior (utils.ts): never baked onto an entity, so a
     *  class match gained/lost mid-game (champion leveling) is honored. Spread
     *  REPLACES the base field — fine while no card prints both a base value and a
     *  bonus for the same key; a stacking card would need explicit handling.
     *  Effect-text class bonuses (Creative Shock's "if you have class bonus, …")
     *  are NOT modeled here — they check championClassMatches in their own effect. */
    classBonus?: Partial<Pick<GACardDef, 'floatingMemory' | 'costReduction' | 'efficiency' | 'intercept'>>;
    /** This ally enters the field rested (Crusader of Aesa) — read at summon. */
    entersRested?: boolean;
    /** Cleave keyword (Hurricane Sweep): an attack card whose attack hits ALL units
     *  a chosen opponent controls and can't be intercepted. Read at attack declaration
     *  off the attacker champion's intent; fans the damage batch across the defender's
     *  whole field (combat.ts). */
    cleave?: boolean;
    /** Prevention config, read by the damage-prevention replacement behaviors
     *  (prevent_1 / prevent_instance) when a shield this card created fires. Static
     *  per card: which damage it filters, an optional side-effect, and expiry. */
    prevention?: {
        /** Which damage this shield prevents: combat only / non-combat only / any. */
        filter: 'combat' | 'noncombat' | 'any';
        /** Spellshield: Arcane — put enlighten on the shielded champion equal to the
         *  damage prevented by a whole-instance shield. */
        gainEnlighten?: boolean;
        /** Expire the shield at end of turn if unused (all current preventions). */
        untilEndOfTurn?: boolean;
    };

    // ── Behavior hooks (populated per wave; loose but typed) ───────────────────
    /** Overrides the cardType prototype's play resolution (summon body, etc.). */
    resolvePlay?: (state: GAState, instance: GACardInstance, controllerId: string, target?: unknown) => GameAction[];
    /** Spell/attack/ability effect on resolution. */
    resolveEffect?: (state: GAState, instance: GACardInstance, controllerId: string, targets?: unknown) => GameAction[];
    /** Conditional POWER bonus for an attack card sitting in a champion's intent,
     *  folded into the champion's attack power when it is read: [Class Bonus] /
     *  state-conditional buffs (Opening Cut's +2, Wind Cutter's +1). `self` is this
     *  card's def, so the hook can test its own classes via championClassMatches. */
    powerBonus?: (state: GAState, controllerId: string, self: GACardDef) => number;
    validateTargets?: (state: GAState, targets: unknown, instance: GACardInstance, controllerId: string) => true | string;
    /** An ADDITIONAL activation cost beyond reserve (sacrifice an ally, return a
     *  regalia to your material deck, an optional extra reserve). Chosen UP FRONT and
     *  riding the ACTIVATE payload's `cost` field (the same "choose now, never a
     *  pending choice" rule reserve/target use); the guard rejects on `error` (gating
     *  legality), execute splices `pay` in before the card hits the stack. `pay` may
     *  also stamp the card (Crux Sight marks itself upgraded). For an OPTIONAL cost, a
     *  declined `cost` returns `{ pay: [] }`. */
    additionalCost?: (state: GAState, self: GACardInstance, actor: string, cost: unknown) => { error?: string; pay?: GameAction[] };
    /** Where this card goes when it finishes resolving (default 'graveyard'). Crux
     *  Sight banishes itself instead when its optional cost was paid. */
    resolveZone?: (state: GAState, self: GACardInstance, controllerId: string) => 'graveyard' | 'banish';
    triggers?: Record<string, GATriggerDef>;
    modifiers?: Record<string, GAModifierDef>;
    /** A regalia's activated ability ("Banish this regalia: draw a card", etc.). */
    activated?: GAActivatedAbility;

    // ── Choice-template hooks (type: 'choice') ────────────────────────────────
    validateAnswer?: (state: GAState, choice: GACardInstance, answer: unknown, chooserId: string) => true | string;
    resolveChoice?: (state: GAState, choice: GACardInstance, answer: unknown, chooserId: string) => GameAction[];
    /** Candidate answers for availableActions (ADDED 2026-07-04 for the client
     *  adapter — SUBMIT_CHOICE's shared enumerate filters these through
     *  validateAnswer). Convention: SINGLES for compositional answers (the
     *  client composes multi-sets; validateAnswer stays the authority), and
     *  the decline arm always enumerable (Totality Law's UI mirror). */
    enumerateAnswers?: (state: GAState, choice: GACardInstance, chooserId: string) => unknown[];
    /** Concurrent choices may be answered from anywhere in the queue by their chooser. */
    concurrent?: boolean;
    /** Choice-template only — the INTERACTION SHAPE of this choice's answer space,
     *  from the closed protocol vocabulary (@cardinal/protocol). Inert engine data
     *  (clients render one widget per shape; conformance proves totality + honesty).
     *  Stamped at init by `stampAnswerShapes` (answerShapes.ts): composable/structural
     *  templates get a curated shape, every other defaults to `{ kind: 'enumerable' }`. */
    answerShape?: InteractionShape;
    /** Choices this card SPAWNS, authored inline (the MTG pattern). Each is lifted at
     *  init into a standalone `type: 'choice'` template with id `<cardId>_<key>` (see
     *  liftInlineChoices) — so a choice's id can never collide with a card id. Post one
     *  via `postChoice(dsl, state, choiceTemplateId(card.id, key), …)`. */
    choices?: Record<string, GAChoiceDef>;
}

/** An inline choice def (see GACardDef.choices). Unlike MTG's leaner lift, GA copies
 *  `modifiers`/`triggers` too, because a GA choice may host effect logic keyed on its
 *  own (lifted) template id — e.g. the temporary buff Ornamental Greatsword grants. */
export interface GAChoiceDef {
    name?: string;
    concurrent?: boolean;
    validateAnswer?: GACardDef['validateAnswer'];
    resolveChoice?: GACardDef['resolveChoice'];
    enumerateAnswers?: GACardDef['enumerateAnswers'];
    modifiers?: GACardDef['modifiers'];
    triggers?: GACardDef['triggers'];
    /** Optional inline interaction-shape declaration (usually left to the central
     *  GA_ANSWER_SHAPES table). */
    answerShape?: GACardDef['answerShape'];
}

export interface GAEntityDef {
    id: string;
}

/** A hydrated card in a zone: the def's props plus per-instance mutable state. */
export type GACardInstance = HydratedEntity<GACardDef> & {
    /** Per-instance counters: damage / enlighten (champion), rested (any unit),
     *  durability (weapon), buff, and choice params (chooser, …). */
    counters?: Record<string, number | boolean | string>;
    /** Owning player, stamped at distribution (rules-bearing, DSL concern). */
    owner?: string;
};

export type GAEntityInstance = HydratedEntity<GAEntityDef>;

export interface GACounters {
    /** Opportunity holder (GA's priority). */
    priority: string | null;
    consecutive_passes: number;
    /** Monotonic id-mint cursor (see mintFromSeq). */
    entity_seq: number;
    game_over: boolean;
    winner: string;
    /** Drew from an empty main deck — a loss condition. */
    decked: Record<string, boolean>;
    /** The once-per-turn materialize latch, reset each turn at wake up. */
    materialized_this_turn: Record<string, boolean>;
    /** Per-player count of attacks declared this turn (reset at wake up). Feeds
     *  ordinal "Nth attack each turn" triggers (Surveillance Stone). Only the turn
     *  player attacks, so in practice one player's count moves per turn. */
    attacks_this_turn: Record<string, number>;
    /** Per-player count of Mage ACTION cards activated this turn (reset at wake up).
     *  Feeds the "first Mage action each turn" ordinal trigger (Rai, Archmage). */
    mage_actions_this_turn: Record<string, number>;
    /** Did this player's CHAMPION declare an attack this turn (not an ally)? Reset at
     *  wake up. Feeds conditional cost reductions (Inspiring Call: "costs 2 less if
     *  your champion has attacked this turn"). */
    champion_attacked_this_turn: Record<string, boolean>;
    /** Did this player's CHAMPION deal combat damage this turn? Reset at wake up.
     *  Feeds Spirit Blade: Infusion's "costs 2 less if your champion has dealt combat
     *  damage this turn". */
    champion_dealt_combat_damage_this_turn: Record<string, boolean>;
    /** Armed on recollection-phase entry; discharged by onStateSettled once
     *  beginning-of-recollection abilities have resolved, running the mandatory
     *  return-memory-to-hand turn-based action then (rules: those abilities go on
     *  the stack first — see Arcanist's Prism). */
    pending_recollection: Record<string, boolean>;
}

export interface GAFields {
    /** The library (hidden even from owner; you know your decklist, not its order). */
    main_deck: Record<string, GACardInstance[]>;
    /** The material deck (champions + regalia; owner may inspect). */
    material_deck: Record<string, GACardInstance[]>;
    hand: Record<string, GACardInstance[]>;
    /** Memory zone — face-down reserved cards; owner may see, but memory costs
     *  banish from here AT RANDOM (visibility ≠ choosability). */
    memory: Record<string, GACardInstance[]>;
    graveyard: Record<string, GACardInstance[]>;
    banish: Record<string, GACardInstance[]>;
    /** Units & regalia in play, partitioned by controller. */
    field: Record<string, GACardInstance[]>;
    /** Passed-level champions beneath the active champion (the lineage stack;
     *  the active champion is the one in `field`). Holds them for inherited
     *  effects (Wave 2). */
    lineage: Record<string, GACardInstance[]>;
    /** The champion's intent: attack cards resolved here provide the champion's
     *  attack power. Spent to the graveyard when the champion attacks. */
    intent: Record<string, GACardInstance[]>;
    /** The Effects Stack (GA's stack; LIFO — top = last element). */
    stack: GACardInstance[];
    /** The live combat, if any: a single combat pseudo-entity carrying the step
     *  machine (attacker/target/defender/step). Empty = not in combat. */
    combat: GACardInstance[];
    /** Mid-resolution choices (the pending-choice primitive; head is active). */
    pending_choices: GACardInstance[];
}
