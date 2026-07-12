// ─── Authored choice-answer enumerators: the un-brewable-compound sweep ──────
//
// The generic candidate soup (mtg/index.ts genericChoiceAnswers) only ever
// emits single-id / null / boolean / scalar answers — it CANNOT brew an
// id-ARRAY (`{discard:[a,b]}`), a zone partition (`{bin:[…],top:[…]}`), a
// bijection (`{hand:x,bottom:y,exile:z}`) or a symbol string (`{colors:'WW'}`).
// A composable choice whose validateAnswer demands one of those shapes is
// therefore offered ZERO legal SUBMIT_CHOICE answers unless it AUTHORS its own
// enumerateAnswers, and a seat-only client hard-stalls on it (the Playability
// Law). cleanup_discard is the reference; this sweep pins that EVERY such
// template now enumerates at least one answer AND that every answer it enumerates
// passes the template's own validateAnswer (bounded, deterministic, all-legal).
//
// One parameterized case per authored enumerator (the per-enumerator focused
// test is overkill at this volume — a single table proves the invariant across
// the whole family, including templates the seat-fuzz campaign rarely reaches:
// planeswalker ultimates, Doomsday, library "any number" searches).

import { MState, makeState, mtgCard, mtgDsl, MtgCardInstance } from './harness.js';

const CHOOSER = 'player_1';

/** A synthetic pending-choice instance addressed to the chooser, carrying the
 *  template's counters (excess / n / kind / … as validateAnswer reads them). */
const choiceInst = (templateId: string, counters: Record<string, unknown>): MtgCardInstance =>
  ({ id: `choice_${templateId}_test`, entityId: templateId, name: templateId, type: 'choice',
     counters: { chooser: CHOOSER, ...counters } }) as unknown as MtgCardInstance;

/** A battlefield permanent (untapped unless overridden). */
const onField = (id: string, entityId: string, extra: Record<string, unknown> = {}): MtgCardInstance =>
  ({ ...mtgCard(id, entityId), counters: { tapped: false, ...extra } }) as MtgCardInstance;

type Fields = Parameters<typeof makeState>[0];

interface Case {
  id: string;
  counters: Record<string, unknown>;
  fields: Fields;
  /** Some enumerators legitimately include the empty selection (up-to / any-
   *  number picks); most must offer a NON-empty answer too. */
  minAnswers?: number;
}

// hand-fill helpers (entityId is irrelevant to these validators — only membership matters).
const HAND = (n: number) => Array.from({ length: n }, (_, i) => mtgCard(`h${i}`, ['island', 'mountain', 'plains', 'forest', 'swamp'][i % 5]!));

const CASES: Case[] = [
  // ── {discard: [K distinct hand ids]} family ──────────────────────────────
  { id: 'cleanup_discard',            counters: { excess: 2 }, fields: { hand: { player_1: HAND(4), player_2: [] } } },
  { id: 'bazaar_of_baghdad_discard',  counters: {},            fields: { hand: { player_1: HAND(4), player_2: [] } } },
  { id: 'currency_converter_toss',    counters: {},            fields: { hand: { player_1: HAND(2), player_2: [] } } },
  { id: 'dack_fayden_toss',           counters: {},            fields: { hand: { player_1: HAND(3), player_2: [] } } },
  { id: 'occult_epiphany_toss',       counters: { x: 2 },      fields: { hand: { player_1: HAND(3), player_2: [] } } },
  { id: 'seasoned_pyromancer_kindle', counters: {},            fields: { hand: { player_1: HAND(3), player_2: [] } } },
  { id: 'three_steps_ahead_discard',  counters: {},            fields: { hand: { player_1: HAND(2), player_2: [] } } },
  { id: 'traumatic_critique_toss',    counters: {},            fields: { hand: { player_1: HAND(2), player_2: [] } } },
  { id: 'wistfulness_toss',           counters: {},            fields: { hand: { player_1: HAND(2), player_2: [] } } },
  { id: 'tersa_lightshatter_loot',    counters: {},            fields: { hand: { player_1: HAND(3), player_2: [] } } },
  { id: 'chain_of_smog_toss',         counters: { n: 2 },      fields: { hand: { player_1: HAND(3), player_2: [] } } },
  { id: 'faithless_looting_toss',     counters: {},            fields: { hand: { player_1: HAND(3), player_2: [] } } },
  { id: 'brainstorm_putback',         counters: {},            fields: { hand: { player_1: HAND(3), player_2: [] } } },

  // ── keep / sacrifice / tap / take subsets of a zone ──────────────────────
  { id: 'balance_keep',   counters: { kind: 'hand', keep: 1 },     fields: { hand: { player_1: HAND(3), player_2: [] } } },
  { id: 'balance_keep',   counters: { kind: 'creature', keep: 1 }, fields: { battlefield: { player_1: [onField('c1', 'anger'), onField('c2', 'anger')], player_2: [] } } },
  { id: 'portal_to_phyrexia_toll', counters: { n: 2 },             fields: { battlefield: { player_1: [onField('c1', 'anger'), onField('c2', 'anger')], player_2: [] } } },
  { id: 'teferi_hero_of_dominaria_untap', counters: {},            fields: { battlefield: { player_1: [onField('l1', 'forest', { tapped: true }), onField('l2', 'island', { tapped: true })], player_2: [] } } },
  { id: 'myr_battlesphere_charge', counters: { sphere: 'sphere' }, fields: { battlefield: { player_1: [onField('sphere', 'myr_battlesphere'), onField('m1', 'myr_token'), onField('m2', 'myr_token')], player_2: [] } } },
  { id: 'torsten_founder_of_benalia_sift', counters: { n: 3 },     fields: { deck: { player_1: [mtgCard('t0', 'anger'), mtgCard('t1', 'forest'), mtgCard('t2', 'lightning_bolt')], player_2: [] } } },
  { id: 'ugin_eye_of_the_storms_tutor', counters: {},             fields: { deck: { player_1: [mtgCard('u0', 'aether_spellbomb'), mtgCard('u1', 'lightning_bolt')], player_2: [] } } },
  { id: 'nissa_who_shakes_the_world_fetch_forests', counters: {}, fields: { deck: { player_1: [mtgCard('f0', 'forest'), mtgCard('f1', 'mountain')], player_2: [] } } },
  { id: 'liliana_of_the_veil_split', counters: { victim: 'player_2' }, fields: { battlefield: { player_1: [], player_2: [onField('p1', 'anger'), onField('p2', 'anger')] } } },

  // ── ordered pile / partition / bijection / palette ───────────────────────
  { id: 'doomsday_pile', counters: { n: 5, self: 'doom_self' }, fields: { deck: { player_1: Array.from({ length: 6 }, (_, i) => mtgCard(`d${i}`, 'island')), player_2: [] } } },
  { id: 'dig_hand_bottom', counters: { ids: 'g0,g1,g2', take: 1 }, fields: { deck: { player_1: [mtgCard('g0', 'island'), mtgCard('g1', 'mountain'), mtgCard('g2', 'plains')], player_2: [] } } },
  { id: 'surveil_bin', counters: { n: 2 }, fields: { deck: { player_1: [mtgCard('s0', 'island'), mtgCard('s1', 'mountain'), mtgCard('s2', 'plains')], player_2: [] } } },
  { id: 'kaito_bane_of_nightmares_surveil', counters: { n: 2, draw: 1 }, fields: { deck: { player_1: [mtgCard('s0', 'island'), mtgCard('s1', 'mountain'), mtgCard('s2', 'plains')], player_2: [] } } },
  { id: 'expressive_iteration_sort', counters: { n: 3 }, fields: { deck: { player_1: [mtgCard('e0', 'island'), mtgCard('e1', 'mountain'), mtgCard('e2', 'plains')], player_2: [] } } },
  { id: 'coalition_relic_hues', counters: { n: 2 }, fields: {} },
];

describe('authored choice-answer enumerators (un-brewable-compound sweep)', () => {
  it.each(CASES)('$id [$counters] enumerates ≥1 answer and every answer validates', (c) => {
    const def = mtgDsl.cards![c.id] as unknown as {
      enumerateAnswers?: (s: MState, choice: MtgCardInstance, pid: string) => unknown[];
      validateAnswer: (s: MState, choice: MtgCardInstance, a: unknown, pid: string) => true | string;
    };
    expect(typeof def.enumerateAnswers).toBe('function'); // authored, not the generic fallback
    const s = makeState(c.fields);
    const inst = choiceInst(c.id, c.counters);
    const answers = def.enumerateAnswers!(s, inst, CHOOSER);

    expect(answers.length).toBeGreaterThanOrEqual(c.minAnswers ?? 1);
    expect(answers.length).toBeLessThanOrEqual(50); // bounded
    // Every enumerated answer must pass the template's own guard.
    const rejects = answers
      .map(a => ({ a, verdict: def.validateAnswer(s, inst, a, CHOOSER) }))
      .filter(r => r.verdict !== true);
    expect(rejects).toEqual([]);
  });
});
