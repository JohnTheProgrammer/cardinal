// ─── MTG interaction-shape declarations — the answerShape sweep ──────────────
//
// Every `types: ['choice']` template in the MTG registry declares its
// interaction shape from the closed protocol vocabulary (@cardinal/protocol).
// `stampAnswerShapes` (called from index.ts at module init) writes
// `def.answerShape` onto every choice template:
//
//   · a template listed in MTG_ANSWER_SHAPES below gets its curated COMPOSABLE
//     shape (the ~60 templates whose answers the client BUILDS — arrange a pile,
//     divide damage, name a card, declare attackers, mulligan);
//   · a card that authored an inline `answerShape` on its `choices` entry keeps
//     it;
//   · every OTHER choice template defaults to `{ kind: 'enumerable' }` — its
//     small answer space is listed by the server's `enumerateAnswers`
//     (the generic candidate soup + the `validateAnswer` guard), and the client
//     renders the offered options with one generic list widget.
//
// This table is the engine-side successor to the client's MTG_CHOICE_FAMILIES
// draft (client/src/games/mtg/choiceFamilies.ts): the shapes were extracted from
// that table's `build` functions and from the structural choice cards' answer
// keys, so a client can eventually derive its widget from the declaration alone
// and delete the local table. Declarations are INERT DATA — they change no
// behavior; the conformance suite proves totality (every template declared) and
// honesty (a template's real answers match its declared shape).

import type { InteractionShape } from '@cardinal/protocol';
import type { GameDefinition } from '@cardinal/engine/engine/types.js';
import type { MtgCounters, MtgFields, MtgCardDef, MtgEntityDef } from './types.js';

// ─── tiny shape constructors (keep the table terse and self-documenting) ─────

const confirm = (key: string, enumerable?: boolean): InteractionShape =>
  ({ kind: 'confirm-decline', key, ...(enumerable ? { enumerable } : {}) });
const targeted = (key: string, opts?: { of?: 'entity' | 'player'; min?: number; max?: number; enumerable?: boolean }): InteractionShape =>
  ({ kind: 'targeted', key, of: opts?.of ?? 'entity',
     ...(opts?.min !== undefined ? { min: opts.min } : {}),
     ...(opts?.max !== undefined ? { max: opts.max } : {}),
     ...(opts?.enumerable ? { enumerable: true } : {}) });
const mode = (key: string, modes?: string[]): InteractionShape =>
  ({ kind: 'mode-select', key, ...(modes ? { modes } : {}) });
const scalar = (key: string, min: number, max: number | 'dynamic'): InteractionShape =>
  ({ kind: 'scalar', key, min, max });
const pickN = (answerKeys: string[], opts?: { min?: number; max?: number | 'dynamic'; ordered?: boolean }): InteractionShape =>
  ({ kind: 'pick-n', answerKeys, min: opts?.min ?? 0,
     ...(opts?.max !== undefined ? { max: opts.max } : {}),
     ...(opts?.ordered ? { ordered: true } : {}) });
const order = (key: string): InteractionShape => ({ kind: 'order', key });
const partition = (bins: string[], ordered?: boolean): InteractionShape =>
  ({ kind: 'partition', bins, ...(ordered ? { ordered } : {}) });
const division = (key: string, total: number | 'dynamic'): InteractionShape =>
  ({ kind: 'division', key, total });
const compose = (schema: string, answerKeys: string[], enumerable?: boolean): InteractionShape =>
  ({ kind: 'compose-declaration', schema, answerKeys, ...(enumerable ? { enumerable } : {}) });
const name = (key: string): InteractionShape => ({ kind: 'name', key });
const palette = (key: string, symbols: string[], count: number | 'dynamic'): InteractionShape =>
  ({ kind: 'palette', key, symbols, count });

const WUBRG = ['W', 'U', 'B', 'R', 'G'];

/** The COMPOSABLE choice templates and their declared shape. Everything not
 *  listed defaults to `{ kind: 'enumerable' }`. Grouped by mechanic family. */
export const MTG_ANSWER_SHAPES: Record<string, InteractionShape> = {
  // ─── structural / system choices ─────────────────────────────────────────
  declare_attackers: compose('attackers', ['attackerIds', 'attackTargets'], true),
  declare_blockers: compose('blockers', ['blocks'], true),
  assign_combat_damage: compose('combat-damage', ['assignments']),
  mulligan: compose('mulligan', ['mulligan', 'keep', 'bottom'], true),
  cleanup_discard: pickN(['discard'], { max: 'dynamic' }),
  order_triggers: order('order'),
  legend_rule: targeted('keep'),
  copy_retarget: targeted('targets', { min: 0 }),
  pay_or_counter: confirm('pay'),
  ward_ransom: confirm('pay'),
  shockland_entry: confirm('payLife', true),
  surveil: confirm('toGraveyard'),

  // ─── scry / arrange / put-back (order or ordered pick from library/hand) ──
  preordain_scry: pickN(['toTop', 'toBottom'], { ordered: true }),
  ponder_arrange: order('order'),
  senseis_divining_top_arrange: order('order'),
  thassas_oracle_arrange: order('order'),
  brainstorm_putback: pickN(['back'], { min: 2, max: 2, ordered: true }),
  doomsday_pile: pickN(['cards'], { max: 'dynamic', ordered: true }),

  // ─── surveil N (partition top-N: graveyard bin vs library top) ───────────
  consider_surveil: confirm('toGraveyard'),
  land_surveil: confirm('toGraveyard'),
  surveil_bin: pickN(['bin', 'top'], { ordered: true }),
  kaito_bane_of_nightmares_surveil: pickN(['bin', 'top'], { ordered: true }),

  // ─── dig (take some to hand, rest to bottom) ─────────────────────────────
  dig_hand_bottom: pickN(['hand', 'bottom'], { max: 'dynamic' }),

  // ─── discard N from hand → { discard: [ids] } ────────────────────────────
  bazaar_of_baghdad_discard: pickN(['discard'], { min: 3, max: 3 }),
  chain_of_smog_toss: pickN(['discard'], { max: 'dynamic' }),
  currency_converter_toss: pickN(['discard'], { min: 1, max: 1 }),
  dack_fayden_toss: pickN(['discard'], { min: 2, max: 2 }),
  faithless_looting_toss: pickN(['discard'], { min: 2, max: 2 }),
  occult_epiphany_toss: pickN(['discard'], { max: 'dynamic' }),
  seasoned_pyromancer_kindle: pickN(['discard'], { min: 2, max: 2 }),
  three_steps_ahead_discard: pickN(['discard'], { min: 1, max: 1 }),
  traumatic_critique_toss: pickN(['discard'], { min: 1, max: 1 }),
  wistfulness_toss: pickN(['discard'], { min: 1, max: 1 }),
  tersa_lightshatter_loot: pickN(['discard'], { min: 0, max: 2 }),
  go_blank_toss: pickN(['discard'], { max: 'dynamic' }),
  // Ward — Discard a card: {} declines (the object is countered), so min 0.
  ward_toll: pickN(['discard'], { max: 'dynamic' }),

  // ─── sacrifice / tap / take / keep lists (subset of a zone) ──────────────
  portal_to_phyrexia_toll: pickN(['sacrifice'], { max: 'dynamic' }),
  teferi_hero_of_dominaria_untap: pickN(['lands'], { min: 0, max: 2 }),
  torsten_founder_of_benalia_sift: pickN(['take']),
  myr_battlesphere_charge: pickN(['tap']),
  nissa_who_shakes_the_world_fetch_forests: pickN(['cards']),
  ugin_eye_of_the_storms_tutor: pickN(['cardIds']),
  // Annihilator's forced sacrifice: exactly min(n, controlled) of the
  // defender's own permanents (batch 11 J).
  emrakul_the_aeons_torn_annihilate: pickN(['sacrifice'], { max: 'dynamic' }),
  // Redcap Melee's nonred rider: exactly one land you control.
  redcap_melee_sacrifice_land: pickN(['sacrifice'], { max: 1, min: 1 }),
  liliana_of_the_veil_split: pickN(['pile']),
  balance_keep: pickN(['keep'], { max: 'dynamic' }),
  lotus_field_toll: pickN(['sacrifice'], { max: 'dynamic' }),
  pore_over_the_pages_untap: pickN(['untap'], { min: 0, max: 2 }),
  behold_the_beyond_search: pickN(['cardIds'], { max: 'dynamic' }),
  emergent_ultimatum_assemble: pickN(['cardIds'], { min: 0, max: 3 }),
  // Hearse's tap ability: up to two cards, constrained to a single graveyard
  // by the validator (the shape can't express the same-bin rule).
  unlicensed_hearse_load: pickN(['cards'], { min: 0, max: 2 }),

  // ─── fixed discrete answers (confirm / mode / pick-one target) ───────────
  cascade: confirm('cast'),
  master_of_death_rise: confirm('rise'),
  vengevine_rise: confirm('rise'),
  squee_goblin_nabob_return: confirm('return'),
  sword_of_the_meek_return: confirm('return'),
  miracle_reveal: confirm('reveal'),
  miracle_cast: confirm('cast'),
  subtlety_tuck: mode('where', ['top', 'bottom']),
  wan_shi_tong_all_knowing_place: mode('position', ['second', 'bottom']),
  the_mightstone_and_weakstone_mode: mode('mode', ['draw', 'weaken']),
  territorial_kavu_marauder: mode('mode', ['loot', 'exile']),
  chain_of_smog_chain: mode('copy'),
  multiversal_passage_attune: mode('type'),
  councils_judgment_vote: targeted('vote'),
  twilight_diviner_pick: targeted('copy'),
  lutri_the_spellchaser_echo_pick: targeted('spell'),
  pillage_the_bog_delve: targeted('toHand'),

  // ─── partition (each revealed card → one of several bins) ────────────────
  expressive_iteration_sort: partition(['hand', 'bottom', 'exile']),

  // ─── division (divide damage among targets) ──────────────────────────────
  fire_covenant_divide: division('division', 'dynamic'),
  fury_divide: division('division', 4),

  // ─── palette (pick mana symbols from WUBRG) ──────────────────────────────
  manamorphose_fix: palette('mana', WUBRG, 2),
  coalition_relic_hues: palette('colors', WUBRG, 'dynamic'),
  brave_the_elements_color: palette('color', WUBRG, 1),
  culling_ritual_harvest: palette('mana', ['B', 'G'], 'dynamic'),

  // ─── name (type-to-search a card name) ───────────────────────────────────
  tamiyo_collector_of_tales_name_a_card: name('name'),
  // Cavern of Souls' as-enters creature type (enumerated from the chooser's
  // own cards; free text accepted by the validator's type-name grammar).
  cavern_of_souls_attune: name('type'),
};

/** The default for any choice template not in {@link MTG_ANSWER_SHAPES}. */
export const ENUMERABLE: InteractionShape = { kind: 'enumerable' };

/** Stamp `answerShape` onto every `types: ['choice']` template: curated shape
 *  first, then any inline-authored one, else the enumerable default. Runs at
 *  module init, AFTER the lifts and the generic-enumerate stamp. */
export function stampAnswerShapes(
  dsl: GameDefinition<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
): void {
  for (const def of Object.values(dsl.cards!)) {
    if (!def.types.includes('choice')) continue;
    def.answerShape = MTG_ANSWER_SHAPES[def.id] ?? def.answerShape ?? ENUMERABLE;
  }
}
