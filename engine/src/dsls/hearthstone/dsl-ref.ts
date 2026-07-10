import { GameDefinition } from '../../engine/types.js';
import { HSCounters, HSFields, HSCardDef, HSEntityDef } from './types.js';

export type HSDsl = GameDefinition<HSCounters, HSFields, HSCardDef, HSEntityDef>;

/**
 * Late-binding registry that breaks the utils/actions/cards → index module
 * cycle. Previously those modules imported `hearthstoneDsl` from index.ts
 * directly — legal ESM, but any top-level access during init would read a
 * silent `undefined` (the "delicate imports" hazard, guarded only by warning
 * comments). Now index.ts assembles the DSL and binds it here once; access
 * happens through this accessor inside hooks, and a premature access fails
 * LOUDLY. Same pattern as src/dsls/mtg/dsl-ref.ts.
 */
let bound: HSDsl | null = null;

export function bindHearthstoneDsl(dsl: HSDsl): void {
    if (bound) throw new Error('bindHearthstoneDsl called twice — the DSL must be assembled exactly once.');
    bound = dsl;
}

export function getHearthstoneDsl(): HSDsl {
    if (!bound) throw new Error('getHearthstoneDsl() before index.ts bound the DSL — a hook ran at module-init time, or a module was imported without importing the hearthstone index.');
    return bound;
}
