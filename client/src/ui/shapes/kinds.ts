// ─── The shape-widget coverage set (dependency-free) ─────────────────────────
// Split out of shapeOverlay.ts so the coverage guards can import the covered
// kinds WITHOUT pulling in PixiJS (which can't load in a bare Node runner).

import type { InteractionShapeKind } from '@cardinal/protocol';

/** An exhaustive `Record` over the vocabulary — a missing key (or a kind
 *  removed from the union) is a compile error. This is the compile-time twin of
 *  the widget registry's mapped-type exhaustiveness in shapeOverlay.ts. */
const SHAPE_KIND_SET: Record<InteractionShapeKind, true> = {
  immediate: true, enumerable: true, 'confirm-decline': true, targeted: true,
  find: true, 'mode-select': true, scalar: true, 'pick-n': true, order: true,
  partition: true, division: true, 'compose-declaration': true, name: true, palette: true,
};

/** Every shape kind the widget registry covers (asserted == the protocol's
 *  `INTERACTION_SHAPE_KINDS` by the coverage guards). */
export const SHAPE_WIDGET_KINDS: InteractionShapeKind[] =
  Object.keys(SHAPE_KIND_SET) as InteractionShapeKind[];
