// ─── MTG choice families — the client-local answerShape draft ───────────────
// Compose-style choices (arrange piles, ordered picks, divide damage, name a
// card) can't be enumerated by the engine — the answer space is combinatorial
// or open — so their SHAPE lives here: one data-only entry per choice template
// id, rendered by a shared family renderer in choices.ts. This table is
// deliberately a stand-in for a future declarative `answerShape` on the
// engine's choice defs (see the cube UI plan, 2026-07-04): when the vocabulary
// stabilizes it migrates into the DSL and this file disappears.
//
// COVERAGE IS ENFORCED: e2e/choice-coverage.test.ts asserts that every MTG
// `type:['choice']` template is either engine-enumerable (renderGeneric can
// show its offers) or has an entry here / a bespoke renderer. A new card whose
// choice the client can't answer turns that test red — it can't reach a
// player and deadlock. When you add such a card, add its shape here.
//
// Keep entries DATA-ONLY — no Pixi, no rendering. Pool/option/build callbacks
// may read engine state and card defs, nothing more.

import { behaviorOf, cardDefOf, mtgDsl } from './engine';
import type { MState, MtgCardInstance } from './engine';

type Answer = Record<string, unknown>;
type Counters = Record<string, unknown>;

/** How many cards an ordered-pick wants: an exact count, every card, any
 *  number, exactly N, up to N — or any of those derived from the counters. */
export type PickCount = number | 'all' | 'any' | { exactly: number } | { upTo: number };

export interface OrderedPickSpec {
  family: 'orderedPick';
  /** Candidate cards in display order (pool order is answer-relevant: the
   *  unpicked rest keeps it). */
  pool: (state: MState, chooser: string, counters: Counters) => MtgCardInstance[];
  pick: PickCount | ((counters: Counters) => PickCount);
  /** Compose the answer from picked ids (in click order) and the unpicked rest. */
  build: (picked: string[], rest: string[]) => Answer;
  hint: string;
  /** Whole-answer escape hatches (Ponder's "shuffle instead"). */
  alternatives?: { label: string; answer: Answer }[];
  /** Per-card pickability (a FILTERED dig — batch 13: Recruitment Officer's
   *  whiff staged unpickable lands and dead-ended). Ineligible cards render
   *  dulled + inert; the pick count clamps to the eligible set. */
  eligible?: (card: MtgCardInstance, state: MState, counters: Counters) => boolean;
}

/** Client-enumerated discrete answers: the engine can't (or won't) enumerate
 *  these, so the CLIENT lists the legal answers — booleans, modes, votes,
 *  pick-one-card. Options carrying a `cardId` render as a clickable card; the
 *  rest as labeled buttons. This is "client-side enumerateAnswers". */
export interface FixedSpec {
  family: 'fixed';
  options: (state: MState, chooser: string, counters: Counters) => { label: string; answer: Answer; cardId?: string }[];
  hint: string;
}

/** Assign each of N revealed cards to exactly one of several labeled bins
 *  (Expressive Iteration: hand / bottom / exile). build receives cardId→binKey. */
export interface PartitionSpec {
  family: 'partition';
  pool: (state: MState, chooser: string, counters: Counters) => MtgCardInstance[];
  bins: { key: string; label: string }[];
  build: (assignment: Record<string, string>) => Answer;
  hint: string;
}

/** Divide `amount` points among candidate targets, each ≥1, summing exactly
 *  (Fire Covenant, Fury). build receives targetId→amount. */
export interface DistributeSpec {
  family: 'distribute';
  amount: (state: MState, chooser: string, counters: Counters) => number;
  targets: (state: MState, chooser: string, counters: Counters) => MtgCardInstance[];
  build: (division: Record<string, number>) => Answer;
  hint: string;
}

/** Pick `count` symbols from a small fixed palette, repeats allowed
 *  (Manamorphose's two mana, Coalition Relic's hues). build receives the keys. */
export interface PaletteSpec {
  family: 'palette';
  symbols: { key: string; label: string; color: number }[];
  count: (counters: Counters) => number;
  build: (keys: string[]) => Answer;
  hint: string;
}

/** Type-to-search a name from a candidate list (Tamiyo names a nonland card). */
export interface NameSpec {
  family: 'name';
  candidates: () => string[];
  build: (name: string) => Answer;
  hint: string;
}

export type FamilySpec = OrderedPickSpec | FixedSpec | PartitionSpec | DistributeSpec | PaletteSpec | NameSpec;

// ─── pool helpers ────────────────────────────────────────────────────────────

const hand = (state: MState, chooser: string): MtgCardInstance[] => state.fields.hand[chooser] || [];
const deck = (state: MState, chooser: string): MtgCardInstance[] => (state.fields.deck[chooser] || []).filter(c => c.entityId !== '');
const graveyard = (state: MState, chooser: string): MtgCardInstance[] => state.fields.graveyard[chooser] || [];
const battlefield = (state: MState, pid: string): MtgCardInstance[] => state.fields.battlefield[pid] || [];
const opponents = (state: MState, chooser: string): string[] => state.players.filter(p => p !== chooser);

/** Revealed top-N of the chooser's library; N rides the choice's `n` counter. */
const deckTop = (state: MState, chooser: string, counters: Counters): MtgCardInstance[] => {
  const n = typeof counters.n === 'number' ? counters.n : 1;
  return deck(state, chooser).slice(0, n);
};

/** The specific revealed cards named by a comma-joined `ids` counter (Flow
 *  State / Stock Up "dig"), resolved against the chooser's now-visible library
 *  in that revealed order. */
const namedDeck = (state: MState, chooser: string, counters: Counters): MtgCardInstance[] => {
  const ids = String(counters.ids ?? '').split(',').filter(Boolean);
  return ids.map(id => deck(state, chooser).find(c => c.id === id)).filter((c): c is MtgCardInstance => !!c);
};

const isType = (card: MtgCardInstance, t: string): boolean => {
  try { return behaviorOf(card).types.includes(t); } catch { return (cardDefOf(card.entityId)?.types ?? []).includes(t); }
};
const creaturesOf = (state: MState, pid: string): MtgCardInstance[] => battlefield(state, pid).filter(c => isType(c, 'creature'));
const landsOf = (state: MState, pid: string): MtgCardInstance[] => battlefield(state, pid).filter(c => isType(c, 'land'));
const allCreatures = (state: MState): MtgCardInstance[] => state.players.flatMap(p => creaturesOf(state, p));
/** Battlefield creatures + planeswalkers across all players (Fury's targets). */
const allCreaturesAndPws = (state: MState): MtgCardInstance[] =>
  state.players.flatMap(p => battlefield(state, p).filter(c => isType(c, 'creature') || isType(c, 'planeswalker')));

const defColorless = (entityId: string): boolean => {
  const def = cardDefOf(entityId);
  if (!def) return false;
  if ((def.colors?.length ?? 0) > 0) return false;
  const pips = String(def.manaCost ?? '').replace(/[0-9x{}/\s]/gi, '');
  return !/[wubrg]/i.test(pips);
};

const WUBRG = [
  { key: 'W', label: 'W', color: 0xf8f6d8 },
  { key: 'U', label: 'U', color: 0x9fd3ff },
  { key: 'B', label: 'B', color: 0xb9a6c9 },
  { key: 'R', label: 'R', color: 0xff9d7a },
  { key: 'G', label: 'G', color: 0x9fdca0 },
];

const mvOf = (b: { manaCost?: string }): number => {
  const m = b.manaCost ?? '';
  let mv = 0;
  for (const pip of m.match(/\{[^}]+\}|./g) ?? []) {
    const t = pip.replace(/[{}]/g, '');
    if (/^\d+$/.test(t)) mv += Number(t);
    else if (t !== 'X') mv += 1;
  }
  return mv;
};
const num = (v: unknown, dflt = 1): number => (typeof v === 'number' ? v : Number(v) || dflt);

export const MTG_CHOICE_FAMILIES: Record<string, FamilySpec> = {
  // ─── scry / arrange / put-back (ordered pick from library or hand) ──────────
  // scryChoiceDef: {toTop: [picked, in order], toBottom: [rest]}
  preordain_scry: {
    family: 'orderedPick', pool: deckTop, pick: 'any',
    build: (picked, rest) => ({ toTop: picked, toBottom: rest }),
    hint: 'Click the cards to KEEP ON TOP in order (1 = topmost); the rest go to the bottom.',
  },
  // Per-card scryChoiceDef lifts (batch 12: the resurrected choice-coverage
  // lint caught these as deadlocks — the authored engine enumeration only
  // covers scry windows ≤ 2, and nothing client-rendered them). Same widget
  // as preordain.
  aangs_iceberg_scry: {
    family: 'orderedPick', pool: deckTop, pick: 'any',
    build: (picked, rest) => ({ toTop: picked, toBottom: rest }),
    hint: 'Click the cards to KEEP ON TOP in order (1 = topmost); the rest go to the bottom.',
  },
  temple_of_malady_scry: {
    family: 'orderedPick', pool: deckTop, pick: 'any',
    build: (picked, rest) => ({ toTop: picked, toBottom: rest }),
    hint: 'Click the cards to KEEP ON TOP in order (1 = topmost); the rest go to the bottom.',
  },
  warden_of_the_inner_sky_scry: {
    family: 'orderedPick', pool: deckTop, pick: 'any',
    build: (picked, rest) => ({ toTop: picked, toBottom: rest }),
    hint: 'Click the cards to KEEP ON TOP in order (1 = topmost); the rest go to the bottom.',
  },
  ponder_arrange: {
    family: 'orderedPick', pool: deckTop, pick: 'all',
    build: picked => ({ order: picked }),
    hint: 'Click every card in the order it should sit (1 = topmost) — or shuffle instead.',
    alternatives: [{ label: 'Shuffle instead', answer: { shuffle: true } }],
  },
  senseis_divining_top_arrange: {
    family: 'orderedPick', pool: deckTop, pick: 'all',
    build: picked => ({ order: picked }),
    hint: 'Click every card in the order it should sit (1 = topmost).',
  },
  brainstorm_putback: {
    family: 'orderedPick', pool: hand, pick: 2,
    build: picked => ({ back: picked }),
    hint: 'Click TWO cards to put back on top of your library (1 = topmost); the rest stay in hand.',
  },

  // ─── surveil (partition top-N between graveyard and library-top) ────────────
  // {toGraveyard: boolean} — surveil 1
  consider_surveil: {
    family: 'orderedPick', pool: deckTop, pick: 'any',
    build: picked => ({ toGraveyard: picked.length > 0 }),
    hint: 'Click the card to put it into your graveyard, or confirm to leave it on top.',
  },
  land_surveil: {
    family: 'orderedPick', pool: deckTop, pick: 'any',
    build: picked => ({ toGraveyard: picked.length > 0 }),
    hint: 'Click the top card to put it into your graveyard, or confirm to leave it on top.',
  },
  // {bin: [to graveyard], top: [kept, in order]} — surveil N
  surveil_bin: {
    family: 'orderedPick', pool: deckTop, pick: 'any',
    build: (picked, rest) => ({ bin: picked, top: rest }),
    hint: 'Click the cards to put into your graveyard; the rest stay on top in order.',
  },
  kaito_bane_of_nightmares_surveil: {
    family: 'orderedPick', pool: deckTop, pick: 'any',
    build: (picked, rest) => ({ bin: picked, top: rest }),
    hint: 'Click the cards to put into your graveyard; the rest stay on top in order.',
  },

  // ─── Flow State / Stock Up dig ──────────────────────────────────────────────
  // {hand: [take], bottom: [rest]}
  dig_hand_bottom: {
    family: 'orderedPick', pool: namedDeck,
    // A "you MAY put it into your hand" dig (counters.optional — Recruitment
    // Officer) is up-to: CONFIRM with zero picks is always live (batch 13
    // follow-up: the exactly-clamp FORCED a take whenever a match existed).
    pick: counters => {
      const cap = Math.min(num(counters.take), String(counters.ids ?? '').split(',').filter(Boolean).length);
      return counters.optional === true ? { upTo: cap } : { exactly: cap };
    },
    build: (picked, rest) => ({ hand: picked, bottom: rest }),
    hint: 'Click the card(s) to put into your HAND; the rest go to the bottom of your library.',
    // Filtered digs (Recruitment Officer's {creature, maxManaValue}) mark
    // non-matching reveals inert; a whiff clamps the pick to 0 so CONFIRM
    // (bottom everything) is immediately live — batch 13's dead end.
    eligible: (card, _s, counters) => {
      const fj = counters.filter as string | undefined;
      if (!fj) return true;
      try {
        const f = JSON.parse(fj) as { creature?: boolean; maxManaValue?: number };
        const b = behaviorOf(card);
        if (f.creature && !b.types.includes('creature')) return false;
        if (f.maxManaValue !== undefined && mvOf(b) > f.maxManaValue) return false;
        return true;
      } catch { return true; }
    },
  },

  // ─── discard N from hand → { discard: [ids] } ───────────────────────────────
  bazaar_of_baghdad_discard: {
    family: 'orderedPick', pool: hand, pick: { exactly: 3 },
    build: picked => ({ discard: picked }), hint: 'Click 3 cards to discard.',
  },
  chain_of_smog_toss: {
    family: 'orderedPick', pool: hand, pick: c => ({ exactly: num(c.n) }),
    build: picked => ({ discard: picked }), hint: 'Click the cards to discard.',
  },
  currency_converter_toss: {
    family: 'orderedPick', pool: hand, pick: { exactly: 1 },
    build: picked => ({ discard: picked }), hint: 'Click 1 card to discard.',
  },
  dack_fayden_toss: {
    family: 'orderedPick', pool: hand, pick: { exactly: 2 },
    build: picked => ({ discard: picked }), hint: 'Click 2 cards to discard.',
  },
  faithless_looting_toss: {
    family: 'orderedPick', pool: hand, pick: { exactly: 2 },
    build: picked => ({ discard: picked }), hint: 'Click 2 cards to discard.',
  },
  occult_epiphany_toss: {
    family: 'orderedPick', pool: hand, pick: c => ({ exactly: num(c.x) }),
    build: picked => ({ discard: picked }), hint: 'Click the cards to discard.',
  },
  seasoned_pyromancer_kindle: {
    family: 'orderedPick', pool: hand, pick: { exactly: 2 },
    build: picked => ({ discard: picked }), hint: 'Click 2 cards to discard.',
  },
  three_steps_ahead_discard: {
    family: 'orderedPick', pool: hand, pick: { exactly: 1 },
    build: picked => ({ discard: picked }), hint: 'Click 1 card to discard.',
  },
  traumatic_critique_toss: {
    family: 'orderedPick', pool: hand, pick: { exactly: 1 },
    build: picked => ({ discard: picked }), hint: 'Click 1 card to discard.',
  },
  wistfulness_toss: {
    family: 'orderedPick', pool: hand, pick: { exactly: 1 },
    build: picked => ({ discard: picked }), hint: 'Click 1 card to discard.',
  },
  tersa_lightshatter_loot: {
    family: 'orderedPick', pool: hand, pick: { upTo: 2 },
    build: picked => ({ discard: picked }), hint: 'Click up to 2 cards to discard (or confirm none).',
  },

  // ─── sacrifice / tap / take / keep lists (ordered pick from a zone) ──────────
  portal_to_phyrexia_toll: {
    family: 'orderedPick', pool: (s, c) => creaturesOf(s, c), pick: c => ({ exactly: num(c.n) }),
    build: picked => ({ sacrifice: picked }), hint: 'Click the creatures to sacrifice.',
  },
  // Lotus Field's ETB toll (batch 13 — the raw-id permutation buttons were
  // the fallback's worst look): pick exactly min(2, other lands) of YOUR
  // lands, excluding the Field itself.
  lotus_field_toll: {
    family: 'orderedPick',
    pool: (s, c, ct) => landsOf(s, c).filter(l => l.id !== (ct.source as string)),
    pick: (_c) => ({ exactly: 2 }),
    build: picked => ({ sacrifice: picked }),
    hint: 'Lotus Field: click the two lands to sacrifice.',
  },
  go_blank_toss: {
    family: 'orderedPick', pool: hand, pick: { exactly: 2 }, // normalizePick clamps to the pool
    build: picked => ({ discard: picked }),
    hint: 'Discard two cards (then your graveyard is exiled).',
  },
  ward_toll: {
    family: 'orderedPick', pool: hand, pick: c => ({ exactly: num(c.amount) }),
    build: picked => ({ discard: picked }),
    hint: 'Ward — discard to pay, or DECLINE (the spell/ability is countered).',
    alternatives: [{ label: 'DECLINE (countered)', answer: {} }],
  },
  unlicensed_hearse_load: {
    family: 'orderedPick',
    pool: (s, _c) => s.players.flatMap(p => s.fields.graveyard[p] ?? []),
    pick: { upTo: 2 },
    build: picked => ({ cards: picked }),
    hint: 'Exile up to two cards from a SINGLE graveyard (or confirm none).',
  },
  behold_the_beyond_search: {
    family: 'orderedPick', pool: deck, pick: { exactly: 3 },
    build: picked => ({ cardIds: picked }),
    hint: 'Choose three cards to put into your hand.',
  },
  emergent_ultimatum_assemble: {
    family: 'orderedPick', pool: deck, pick: { upTo: 3 },
    build: picked => ({ cardIds: picked }),
    hint: 'Choose up to three monocolored cards with different names to exile.',
  },
  // Annihilator (batch 11 J): pick-exactly-N over YOUR battlefield — the
  // generic branch rendered the server's single representative combination as
  // one comma-joined button. normalizePick clamps 6 to the pool size.
  emrakul_the_aeons_torn_annihilate: {
    family: 'orderedPick', pool: (s, c) => battlefield(s, c), pick: c => ({ exactly: num(c.n) }),
    build: picked => ({ sacrifice: picked }),
    hint: 'Annihilator 6 — click the permanents you sacrifice.',
  },
  teferi_hero_of_dominaria_untap: {
    family: 'orderedPick', pool: (s, c) => landsOf(s, c), pick: { upTo: 2 },
    build: picked => ({ lands: picked }), hint: 'Click up to 2 lands to untap (or confirm none).',
  },
  torsten_founder_of_benalia_sift: {
    family: 'orderedPick',
    pool: (s, c, ct) => deckTop(s, c, ct).filter(card => isType(card, 'creature') || isType(card, 'land')),
    pick: 'any', build: picked => ({ take: picked }),
    hint: 'Click the creatures/lands to put into your hand; the rest go to the bottom.',
  },
  myr_battlesphere_charge: {
    family: 'orderedPick',
    pool: (s, c, ct) => battlefield(s, c).filter(p =>
      p.id !== ct.sphere && !p.counters?.tapped && (behaviorOf(p).subtypes ?? []).includes('Myr')),
    pick: 'any', build: picked => ({ tap: picked }),
    hint: 'Click the untapped Myr to tap for extra battlesphere damage (or confirm none).',
  },
  nissa_who_shakes_the_world_fetch_forests: {
    family: 'orderedPick',
    pool: (s, c) => deck(s, c).filter(card => (behaviorOf(card).subtypes ?? []).includes('Forest')),
    pick: 'any', build: picked => ({ cards: picked }),
    hint: 'Click the Forest cards to put onto the battlefield (or confirm none).',
  },
  ugin_eye_of_the_storms_tutor: {
    family: 'orderedPick',
    pool: (s, c) => deck(s, c).filter(card => !isType(card, 'land') && defColorless(card.entityId)),
    pick: 'any', build: picked => ({ cardIds: picked }),
    hint: 'Click the colorless nonland cards to cast for free (or confirm none).',
  },
  doomsday_pile: {
    family: 'orderedPick',
    pool: (s, c, ct) => [...deck(s, c), ...graveyard(s, c)].filter(card => card.id !== ct.self),
    pick: c => ({ exactly: num(c.n) }),
    build: picked => ({ cards: picked }),
    hint: 'Click 5 cards in order — the FIRST click ends up on top of your library.',
  },
  liliana_of_the_veil_split: {
    family: 'orderedPick',
    pool: (s, _c, ct) => battlefield(s, String(ct.victim)),
    pick: 'any', build: picked => ({ pile: picked }),
    hint: "Click the permanents for pile ONE; the rest form pile two. They choose a pile to keep.",
  },
  balance_keep: {
    family: 'orderedPick',
    pool: (s, c, ct) => ct.kind === 'hand' ? hand(s, c)
      : ct.kind === 'creature' ? creaturesOf(s, c) : landsOf(s, c),
    pick: c => ({ exactly: num(c.keep, 0) }),
    build: picked => ({ keep: picked }),
    hint: 'Click the cards to KEEP; the rest are sacrificed/discarded.',
  },

  // ─── fixed (client-enumerated discrete answers) ─────────────────────────────
  cascade: {
    family: 'fixed', hint: 'Cascade — cast the exiled card for free, or put it on the bottom.',
    options: (_s, _c, ct) => ct.hit
      ? [{ label: 'Cast it for free', answer: { cast: true } }, { label: 'Put on bottom', answer: { cast: false } }]
      : [{ label: 'Continue (nothing castable)', answer: { cast: false } }],
  },
  master_of_death_rise: {
    family: 'fixed', hint: 'Return Master of Death from your graveyard?',
    options: () => [{ label: 'Return it to hand', answer: { rise: true } }, { label: 'Leave in graveyard', answer: { rise: false } }],
  },
  vengevine_rise: {
    family: 'fixed', hint: 'Return Vengevine from your graveyard?',
    options: () => [{ label: 'Return it to battlefield', answer: { rise: true } }, { label: 'Leave in graveyard', answer: { rise: false } }],
  },
  squee_goblin_nabob_return: {
    family: 'fixed', hint: 'Return Squee from your graveyard to your hand?',
    options: () => [{ label: 'Return to hand', answer: { return: true } }, { label: 'Leave in graveyard', answer: { return: false } }],
  },
  sword_of_the_meek_return: {
    family: 'fixed', hint: 'Return Sword of the Meek from your graveyard and attach it to that 1/1?',
    options: () => [{ label: 'Return & attach', answer: { return: true } }, { label: 'Leave in graveyard', answer: { return: false } }],
  },
  subtlety_tuck: {
    family: 'fixed', hint: 'Put the countered creature/planeswalker where?',
    options: () => [{ label: 'On top of library', answer: { where: 'top' } }, { label: 'On bottom of library', answer: { where: 'bottom' } }],
  },
  wan_shi_tong_all_knowing_place: {
    family: 'fixed', hint: 'Place the card where?',
    options: () => [{ label: 'Second from top', answer: { position: 'second' } }, { label: 'Bottom of library', answer: { position: 'bottom' } }],
  },
  the_mightstone_and_weakstone_mode: {
    family: 'fixed', hint: 'Draw two cards, or shrink target creature until it leaves.',
    options: (s) => [
      { label: 'Draw two cards', answer: { mode: 'draw' } },
      ...allCreatures(s).map(c => ({ label: `Weaken ${c.name}`, answer: { mode: 'weaken', target: c.id }, cardId: c.id })),
    ],
  },
  territorial_kavu_marauder: {
    family: 'fixed', hint: 'Loot (draw then discard), or exile a card from a graveyard.',
    options: (s, c) => {
      const h = hand(s, c);
      const loot = h.length > 0
        ? h.map(card => ({ label: `Loot — discard ${card.name}`, answer: { mode: 'loot', discard: card.id }, cardId: card.id }))
        : [{ label: 'Loot (no cards to discard)', answer: { mode: 'loot' } }];
      const gy = s.players.flatMap(p => graveyard(s, p));
      return [
        ...loot,
        { label: 'Exile: skip', answer: { mode: 'exile' } },
        ...gy.map(card => ({ label: `Exile ${card.name}`, answer: { mode: 'exile', card: card.id }, cardId: card.id })),
      ];
    },
  },
  chain_of_smog_chain: {
    family: 'fixed', hint: 'Copy Chain of Smog, choosing a new target player?',
    options: (s, c) => [
      { label: "Don't copy", answer: { copy: false } },
      ...opponents(s, c).map(p => ({ label: `Copy → ${p}`, answer: { copy: true, target: p } })),
      { label: `Copy → yourself`, answer: { copy: true, target: c } },
    ],
  },
  // Bauble looks (batch 7 G): the acknowledge choice that holds a momentary
  // peek open — the card face renders via the params-named cardId.
  urzas_bauble_peek: {
    family: 'fixed', hint: 'A random card from their hand:',
    options: () => [{ label: 'OK', answer: { done: true } }],
  },
  mishras_bauble_look: {
    family: 'fixed', hint: 'The top card of their library:',
    options: () => [{ label: 'OK', answer: { done: true } }],
  },
  miracle_reveal: {
    family: 'fixed', hint: 'You drew a Miracle card. Reveal it?',
    options: () => [
      { label: 'Reveal', answer: { reveal: true } },
      { label: 'Do not reveal', answer: { reveal: false } },
    ],
  },
  miracle_cast: {
    family: 'fixed', hint: 'Cast this card for its miracle cost?',
    options: () => [
      { label: 'Cast for Miracle cost', answer: { cast: true } },
      { label: 'Do not cast', answer: { cast: false } },
    ],
  },
  councils_judgment_vote: {
    family: 'fixed', hint: 'Vote for a nonland permanent an opponent controls to exile.',
    options: (s, c) => opponents(s, c)
      .flatMap(p => battlefield(s, p).filter(perm => !isType(perm, 'land')))
      .map(perm => ({ label: `Vote: ${perm.name}`, answer: { vote: perm.id }, cardId: perm.id })),
  },
  twilight_diviner_pick: {
    family: 'fixed', hint: 'Choose a creature that entered this turn to copy.',
    options: (s, _c, ct) => String(ct.candidates ?? '').split(',').filter(Boolean).map(id => {
      const found = s.players.flatMap(p => battlefield(s, p)).find(c => c.id === id);
      return { label: `Copy ${found?.name ?? id}`, answer: { copy: id }, cardId: id };
    }),
  },
  lutri_the_spellchaser_echo_pick: {
    family: 'fixed', hint: 'Copy one of your instant/sorcery spells on the stack.',
    options: (s, c) => (s.fields.stack || [])
      .filter(sp => sp.counters?.controller === c && (isType(sp, 'instant') || isType(sp, 'sorcery')))
      .map(sp => ({ label: `Copy ${sp.name}`, answer: { spell: sp.id }, cardId: sp.id })),
  },
  pillage_the_bog_delve: {
    family: 'fixed', hint: 'Choose one revealed card to put into your hand; the rest go to the bottom.',
    options: (s, chooser, ct) => String(ct.looked ?? '').split(',').filter(Boolean).map(id => {
      const card = deck(s, chooser).find(x => x.id === id);
      return { label: card?.name ?? id, answer: { toHand: id }, cardId: id };
    }),
  },
  multiversal_passage_attune: {
    family: 'fixed', hint: 'Choose a basic land type. Pay 2 life to enter untapped, or enter tapped.',
    options: (s, c) => {
      const canPay = (s.counters.health?.[c] ?? 0) >= 2;
      return ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].flatMap(t => [
        { label: `${t} — tapped`, answer: { type: t, payLife: false } },
        ...(canPay ? [{ label: `${t} — pay 2 life, untapped`, answer: { type: t, payLife: true } }] : []),
      ]);
    },
  },

  // ─── partition (each card to one of several bins) ───────────────────────────
  expressive_iteration_sort: {
    family: 'partition', pool: deckTop,
    bins: [{ key: 'hand', label: 'Hand' }, { key: 'bottom', label: 'Bottom' }, { key: 'exile', label: 'Exile (play later)' }],
    build: assignment => {
      const out: Answer = {};
      for (const [id, bin] of Object.entries(assignment)) out[bin] = id;
      return out;
    },
    hint: 'Send each card to your hand, the bottom of your library, or exile (castable this turn).',
  },

  // ─── distribute (divide damage among targets) ───────────────────────────────
  fire_covenant_divide: {
    family: 'distribute', amount: (_s, _c, ct) => num(ct.x),
    targets: s => allCreatures(s),
    build: division => ({ division }),
    hint: 'Divide the damage among any number of creatures (each gets at least 1).',
  },
  fury_divide: {
    family: 'distribute', amount: () => 4,
    targets: s => allCreaturesAndPws(s),
    build: division => ({ division }),
    hint: 'Divide 4 damage among any number of creatures/planeswalkers (each gets at least 1).',
  },

  // ─── palette (pick symbols from a fixed set) ────────────────────────────────
  manamorphose_fix: {
    family: 'palette', symbols: WUBRG, count: () => 2,
    build: keys => ({ mana: keys.join('') }),
    hint: 'Choose two mana of any colors.',
  },
  coalition_relic_hues: {
    family: 'palette', symbols: WUBRG, count: c => num(c.n),
    build: keys => ({ colors: keys.join('') }),
    hint: 'Choose the colors of mana to add.',
  },

  // ─── name (type-to-search a card name) ──────────────────────────────────────
  tamiyo_collector_of_tales_name_a_card: {
    family: 'name',
    candidates: () => Object.values(mtgDsl.cards ?? {})
      .filter(d => !!d.name && Array.isArray(d.types) && !d.types.includes('land'))
      .map(d => d.name),
    build: name => ({ name }),
    hint: 'Name a nonland card.',
  },
};
