// ─── Interaction-shape vocabulary — the seat contract's answer grammar ───────
//
// Every choice template (and, later, every composable action) across the three
// games DECLARES its interaction shape from THIS closed vocabulary. The payoff
// is symmetric:
//
//   · CLIENTS implement one widget per shape — a `pick-n` widget, an `order`
//     widget, a `division` widget — instead of one bespoke renderer per card.
//     A new card whose choice reuses an existing shape needs NO client work.
//   · CONFORMANCE TESTS in the engine assert the declarations are TOTAL (every
//     choice template carries one) and HONEST (a template's real answers match
//     the shape it advertises), so an undeclared or lying template fails CI
//     rather than deadlocking a seat at runtime.
//
// A choice is either **enumerable** (a small answer space the server lists via
// `enumerateAnswers` — the client renders the offered options with a generic
// list widget) or it declares a **composable** shape (a combinatorial or open
// answer space the client BUILDS — arrange a pile, divide damage, name a card),
// or BOTH (`enumerable: true` on a composable shape — the best case, where a
// client may compose OR pick from the server's representative offers).
//
// PRESENTATION IS NOT DECLARED. A client derives layout (which zone to draw the
// candidates from, glows, drag targets) from the shape PLUS the candidate zones
// in its view. The advisory `presentation` hint below exists in the type but is
// deliberately UNUSED today — shape + zones is enough.
//
// This file is dependency-free (pure types + one const + one pure helper), so it
// carries zero runtime weight into the browser bundle, exactly like the rest of
// the wire protocol.

/** Bump when a shape's semantics change in a way a client must react to (a new
 *  kind, a renamed/retyped field). Additive JSDoc/exemplar edits don't bump. */
// v2: added the 'find' kind (search a revealed zone or fail to find) — the
// search UI pattern was previously folded into 'enumerable', which forced
// clients to duck-type search pickers on the raw `cardId` answer key.
export const INTERACTION_SHAPES_VERSION = 2;

/** Fields common to every shape. */
interface ShapeBase {
  /** ADVISORY presentation hint (e.g. 'stack', 'hand'). Clients derive layout
   *  from shape + candidate zones; this is a tie-breaker at most and is UNUSED
   *  today. Never required to render a shape. */
  presentation?: string;
  /** True when the SERVER also enumerates this shape's answers (the template
   *  has an authored `enumerateAnswers`, so `SUBMIT_CHOICE` offers a
   *  representative list). A client may then compose the answer OR pick an
   *  offered one. Absent/false on a composable shape ⇒ the client MUST build the
   *  answer; the server's generic soup only feeds bots. */
  enumerable?: boolean;
}

/**
 * A forced acknowledgment with no real decision — the answer is `{}`. Rare:
 * used when a template must be posted (a resolution seam) but the chooser has
 * nothing to decide.
 */
export interface ImmediateShape extends ShapeBase {
  kind: 'immediate';
}

/**
 * The MARKER shape: a small, discrete answer space the SERVER enumerates
 * (`enumerateAnswers` + the `validateAnswer` guard). The client needs no
 * composition logic — it renders the offered `SUBMIT_CHOICE` answers with one
 * generic list widget. This is the default for the large majority of choices,
 * whose answers are a handful of `{target: id}` / `{pay: bool}` / `{mode: k}`
 * options the server can list cheaply.
 *
 * Exemplars: `sheoldreds_edict_pick` (pick a creature to sacrifice),
 * `banish_for_draw` (GA yes/no).
 */
export interface EnumerableShape extends ShapeBase {
  kind: 'enumerable';
}

/**
 * A binary yes/no under a single boolean answer key.
 *
 * Exemplars: `pay_or_counter` → `{ pay: boolean }`; `shockland_entry` →
 * `{ payLife: boolean }`; `master_of_death_rise` → `{ rise: boolean }`.
 */
export interface ConfirmDeclineShape extends ShapeBase {
  kind: 'confirm-decline';
  /** The boolean answer key. Answer: `{ [key]: true | false }`. */
  key: string;
}

/**
 * Choose one (or a bounded few) target — an entity or a player — from a
 * candidate pool the client reads out of its own view. Distinct from a full
 * `pick-n`: the answer is a single id (or `null` to decline an optional target),
 * not an ordered pile.
 *
 * Exemplars: `legend_rule` → `{ keep: <permanentId> }`; `councils_judgment_vote`
 * → `{ vote: <permanentId> }`; `copy_retarget` → `{ targets: [<id>] | null }`.
 */
export interface TargetedShape extends ShapeBase {
  kind: 'targeted';
  /** The answer key holding the chosen id (or id array / null). */
  key: string;
  /** What the id refers to. */
  of: 'entity' | 'player';
  /** Minimum targets (0 ⇒ the target is optional / declinable). Default 1. */
  min?: number;
  /** Maximum targets. Default 1. */
  max?: number;
}

/**
 * Search a REVEALED zone for one card matching a template-defined filter, or
 * fail to find (CR 701.19). Distinct from `enumerable` — the UI pattern is a
 * POOL view: the chooser sees the WHOLE revealed zone (non-matching cards
 * visible but inert, so a zero-find is VERIFIABLE) and stages one legal card
 * or declines. Answer: `{ [key]: <cardId> }`, or `{ [key]: null }` to fail.
 * By convention `key` is 'cardId', and the engine's answer-key distinctness
 * lint RESERVES that key for this kind — a client may therefore key its
 * search widget on the declared shape, never on the raw answer key.
 *
 * Exemplars: `demonic_tutor_search`, `fetch_land_search`,
 * `cycling_search_pick` — every `searchAnswerHooks` template.
 */
export interface FindShape extends ShapeBase {
  kind: 'find';
  /** The answer key holding the found card id (null = fail to find). */
  key: string;
  /** The searched zone, advisory (the pool the client renders). */
  pool?: string;
}

/**
 * Choose one of a fixed set of labeled modes, which the client CANNOT enumerate
 * from state alone (unlike an enumerable pick-one) — often the mode carries a
 * sub-selection (a target, a color) the client composes alongside it.
 *
 * Exemplars: `the_mightstone_and_weakstone_mode` → `{ mode: 'draw' }` |
 * `{ mode: 'weaken', target: <id> }`; `intercept` (GA) → `{ redirect: false }` |
 * `{ redirect: true, allyId: <id> }`; `multiversal_passage_attune` →
 * `{ type: 'Island', payLife: boolean }`.
 */
export interface ModeSelectShape extends ShapeBase {
  kind: 'mode-select';
  /** The answer key naming the chosen mode. */
  key: string;
  /** Known mode names when fixed and small (advisory — a client may also read
   *  them from the offered enumerable answers). */
  modes?: string[];
}

/**
 * Choose an integer in an inclusive range (a magnitude), under one answer key.
 *
 * Exemplars: `galvanic_discharge_spend` → `{ spend: n }` (0..energy); a
 * "sacrifice N" prompt → `{ sacrifice: n }`.
 */
export interface ScalarShape extends ShapeBase {
  kind: 'scalar';
  /** The numeric answer key. Answer: `{ [key]: n }`. */
  key: string;
  min: number;
  /** Inclusive upper bound; `'dynamic'` when it is read from the choice's own
   *  counters at render time (e.g. current energy). */
  max: number | 'dynamic';
}

/**
 * Choose a SUBSET of size within `[min, max]` from a candidate list. When
 * `ordered` is set, the click order is answer-relevant (scry "keep on top in
 * order"); otherwise only the set matters (discard N). The answer may populate
 * one key (the picked ids) or two (`answerKeys[0]` = picked, `answerKeys[1]` =
 * the determined rest).
 *
 * Exemplars: `faithless_looting_toss` → `{ discard: [id, id] }` (min=max=2);
 * `preordain_scry` → `{ toTop: [ordered], toBottom: [rest] }` (ordered);
 * `retaliation` (GA) → `{ retaliators: [id, …] }`.
 */
export interface PickNShape extends ShapeBase {
  kind: 'pick-n';
  /** The answer key(s) this pick populates — `[pickedKey]`, or
   *  `[pickedKey, restKey]` when the unpicked remainder rides its own key. */
  answerKeys: string[];
  min: number;
  /** Inclusive upper bound; `'dynamic'` when derived from the choice's counters
   *  (e.g. the revealed count), and absent ⇒ unbounded ("any number"). */
  max?: number | 'dynamic';
  /** Click order is answer-relevant (an ordered prefix, e.g. scry). */
  ordered?: boolean;
}

/**
 * Arrange an ENTIRE list into a sequence — every item is placed, only the order
 * is decided. The answer is one ordered array (of entity ids, or of indices for
 * abstract slots like trigger firings).
 *
 * Exemplars: `ponder_arrange` → `{ order: [id, id, id] }`; `order_triggers` →
 * `{ order: [0, 1] }` (firing indices); `arcanists_prism_order` (GA).
 */
export interface OrderShape extends ShapeBase {
  kind: 'order';
  /** The answer key holding the ordered array. */
  key: string;
}

/**
 * Assign each of the revealed items to exactly one of several named BINS. One
 * bin may be ordered (a scry-like top). The answer names each bin as a key.
 *
 * Exemplars: `expressive_iteration_sort` → `{ hand: id, bottom: id, exile: id }`
 * over bins hand/bottom/exile; `glimpse` (GA) → `{ top: [ordered], bottom: [] }`;
 * `liliana_of_the_veil_split` → two piles.
 */
export interface PartitionShape extends ShapeBase {
  kind: 'partition';
  /** The bin keys each item may be assigned to (also the answer keys). */
  bins: string[];
  /** The first bin is order-relevant (a scry top). */
  ordered?: boolean;
}

/**
 * Divide a numeric TOTAL among candidate targets — each chosen target gets ≥1
 * and the assignments sum to the total. The answer is a target→amount map (or a
 * `[{target, amount}]` list for multi-source combat).
 *
 * Exemplars: `fire_covenant_divide` → `{ division: { [id]: n } }` (total = X);
 * `fury_divide` → 4 among creatures/planeswalkers; `assign_combat_damage` →
 * `{ assignments: { [attackerId]: { [blockerId]: n } } }`.
 */
export interface DivisionShape extends ShapeBase {
  kind: 'division';
  /** The answer key holding the division. */
  key: string;
  /** The fixed total, or `'dynamic'` when read from the choice's counters (X). */
  total: number | 'dynamic';
}

/**
 * Build a BESPOKE multi-field declaration the engine can neither enumerate nor
 * reduce to a simpler shape — combat declarations and mulligans. The client
 * ships a purpose-built widget keyed by `schema`; `answerKeys` lists the answer
 * fields so conformance can still check the declaration is well-formed.
 *
 * Exemplars: `declare_attackers` (schema 'attackers') →
 * `{ attackerIds: [id], attackTargets?: {…} }`; `declare_blockers`
 * (schema 'blockers') → `{ blocks: [{ blockerId, attackerId }] }`; `mulligan`
 * (schema 'mulligan') → `{ mulligan: true }` | `{ keep: true, bottom: [id] }`.
 */
export interface ComposeDeclarationShape extends ShapeBase {
  kind: 'compose-declaration';
  /** Names the bespoke declaration widget (stable — clients key off it). */
  schema: string;
  /** The top-level answer keys this declaration may populate. */
  answerKeys: string[];
}

/**
 * Name a card by typing/searching a name from a candidate namespace (open-ended,
 * never enumerable as ids).
 *
 * Exemplar: `tamiyo_collector_of_tales_name_a_card` → `{ name: 'Lightning Bolt' }`.
 */
export interface NameShape extends ShapeBase {
  kind: 'name';
  /** The string answer key. Answer: `{ [key]: '<card name>' }`. */
  key: string;
}

/**
 * Pick `count` symbols from a small fixed PALETTE, repeats allowed — the answer
 * is the chosen symbols joined into a string.
 *
 * Exemplars: `manamorphose_fix` → `{ mana: 'UR' }` (count 2 over WUBRG);
 * `coalition_relic_hues` → `{ colors: 'WU' }` (count dynamic).
 */
export interface PaletteShape extends ShapeBase {
  kind: 'palette';
  /** The string answer key holding the joined symbols. */
  key: string;
  /** The palette to pick from (e.g. `['W','U','B','R','G']`). */
  symbols: string[];
  /** How many symbols to pick; `'dynamic'` when read from the choice's counters. */
  count: number | 'dynamic';
}

/** The closed interaction-shape vocabulary (v1). One widget per kind. */
export type InteractionShape =
  | ImmediateShape
  | EnumerableShape
  | ConfirmDeclineShape
  | TargetedShape
  | FindShape
  | ModeSelectShape
  | ScalarShape
  | PickNShape
  | OrderShape
  | PartitionShape
  | DivisionShape
  | ComposeDeclarationShape
  | NameShape
  | PaletteShape;

/** Every declared shape kind (for exhaustive iteration in tooling/tests). */
export const INTERACTION_SHAPE_KINDS = [
  'immediate',
  'enumerable',
  'confirm-decline',
  'targeted',
  'find',
  'mode-select',
  'scalar',
  'pick-n',
  'order',
  'partition',
  'division',
  'compose-declaration',
  'name',
  'palette',
] as const;

export type InteractionShapeKind = (typeof INTERACTION_SHAPE_KINDS)[number];

/**
 * The top-level answer keys a composed answer to `shape` may populate — the one
 * datum a client needs to know WHERE to write its answer, and the hook the
 * honesty conformance test uses to check a template's real answers match the
 * shape it declares. Empty for `immediate` (answer is `{}`) and `enumerable`
 * (the server dictates the whole answer object).
 */
export function answerKeysOf(shape: InteractionShape): string[] {
  switch (shape.kind) {
    case 'immediate':
    case 'enumerable':
      return [];
    case 'pick-n':
    case 'compose-declaration':
      return shape.answerKeys;
    case 'partition':
      return shape.bins;
    default:
      return [shape.key];
  }
}
