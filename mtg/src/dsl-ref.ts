import { GameDefinition } from '@cardinal/engine/engine/types.js';
import { MtgCounters, MtgFields, MtgCardDef, MtgEntityDef } from './types.js';

export type MtgDsl = GameDefinition<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

/**
 * Late-binding registry that breaks the module cycle a directory split would
 * otherwise create: card/action/phase modules need to consult the assembled
 * DSL (getCardBehavior, template lookups), but the DSL object is assembled in
 * index.ts FROM those modules. Importing `mtgDsl` from index.ts inside them
 * would be a circular import whose failure mode is a silent `undefined` at the
 * first top-level access (the hearthstone hazard). Instead, every module
 * imports this leaf; index.ts assembles the DSL and binds it here, once, at
 * module-init time. All access happens inside hooks (which only run after
 * init), and a premature access fails LOUDLY instead of propagating undefined.
 */
let bound: MtgDsl | null = null;

export function bindMtgDsl(dsl: MtgDsl): void {
    if (bound) throw new Error('bindMtgDsl called twice — the MTG DSL must be assembled exactly once.');
    bound = dsl;
}

export function getMtgDsl(): MtgDsl {
    if (!bound) throw new Error('getMtgDsl() before index.ts bound the DSL — a hook ran at module-init time, or a module was imported without importing the mtg index.');
    return bound;
}
