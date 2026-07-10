// ─── Grand Archive interaction-shape declarations ────────────────────────────
//
// Every `type: 'choice'` template declares its interaction shape from the closed
// protocol vocabulary (@cardinal/protocol). `stampAnswerShapes` (called from
// index.ts at init) writes the curated composable shape for the templates below
// and `{ kind: 'enumerable' }` for every other choice (whose small answer space
// the server enumerates). Inert engine data — conformance proves totality +
// honesty. See the MTG twin (dsls/mtg/answerShapes.ts) for the full rationale.

import type { InteractionShape } from '@cardinal/protocol';
import type { GameDefinition } from '../../engine/types.js';
import type { GACounters, GAFields, GACardDef, GAEntityDef } from './types.js';

/** Composable GA choice templates and their shapes. Unlisted → enumerable. */
export const GA_ANSWER_SHAPES: Record<string, InteractionShape> = {
  // Combat / trigger structure.
  order_triggers: { kind: 'order', key: 'order' },
  intercept: { kind: 'mode-select', key: 'redirect', modes: ['redirect'] , enumerable: true },
  retaliation: { kind: 'pick-n', answerKeys: ['retaliators'], min: 0, enumerable: true },
  // Scry-like: arrange the revealed cards between an ordered top and the bottom.
  glimpse: { kind: 'partition', bins: ['top', 'bottom'], ordered: true, enumerable: true },
  // Arrange the whole revealed pile.
  arcanists_prism_order: { kind: 'order', key: 'order' },
  // Optional cost yes/no.
  banish_for_draw: { kind: 'confirm-decline', key: 'banish', enumerable: true },
  // Divide durability damage across weapons/targets (bespoke multi-field).
  spirit_blade_dispersion_resolve: {
    kind: 'compose-declaration', schema: 'spirit-blade-dispersion', answerKeys: ['weapons', 'split'],
  },
};

const ENUMERABLE: InteractionShape = { kind: 'enumerable' };

/** Stamp `answerShape` onto every `type: 'choice'` template: curated shape,
 *  then inline-authored, else the enumerable default. */
export function stampAnswerShapes(
  dsl: GameDefinition<GACounters, GAFields, GACardDef, GAEntityDef> & {
    cards?: Record<string, GACardDef>;
  },
): void {
  for (const def of Object.values(dsl.cards ?? {})) {
    if (def.type !== 'choice') continue;
    def.answerShape = GA_ANSWER_SHAPES[def.id] ?? def.answerShape ?? ENUMERABLE;
  }
}
