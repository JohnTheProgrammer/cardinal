import { GameDefinition } from '../../engine/types.js';
import { GACounters, GAFields, GACardDef, GAEntityDef } from './types.js';

export type GADsl = GameDefinition<GACounters, GAFields, GACardDef, GAEntityDef>;

/**
 * Late-binding registry that breaks the module cycle the directory split would
 * otherwise create: card/action/phase modules consult the assembled DSL
 * (getCardBehavior, template lookups), but the DSL object is built in index.ts
 * FROM those modules. Importing `grandArchiveDsl` from index.ts inside them
 * would be a circular import whose failure mode is a silent `undefined` at the
 * first top-level access. Instead every module imports this leaf; index.ts
 * assembles the DSL and binds it here once, at module-init time. All access
 * happens inside hooks (which run only after init), and a premature access
 * fails LOUDLY instead of propagating undefined. (See CLAUDE.md dsl-ref rule.)
 */
let bound: GADsl | null = null;

export function bindGrandArchiveDsl(dsl: GADsl): void {
    if (bound) throw new Error('bindGrandArchiveDsl called twice — the GA DSL must be assembled exactly once.');
    bound = dsl;
}

export function getGrandArchiveDsl(): GADsl {
    if (!bound) throw new Error('getGrandArchiveDsl() before index.ts bound the DSL — a hook ran at module-init time, or a module was imported without importing the grand-archive index.');
    return bound;
}
