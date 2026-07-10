---
name: action-construction
description: Convention for building built-in engine actions — use the typed constructors in src/engine/actions.ts, not raw object literals
metadata:
  type: reference
---

`src/engine/actions.ts` (as of 2026-07-01; was `src/actions.ts` — import via the `../engine/index.js` barrel; see [[repo-structure]]) exports named payload interfaces (`ModifyCounterPayload`, `MoveEntityPayload`, `AddModifierPayload`, `RemoveModifierPayload`, `ModifyEntityCounterPayload`) and typed constructor helpers (`modifyCounter`, `moveEntity`, `addModifier`, `removeModifier`, `modifyEntityCounter`, `generateRandom`). Prefer these over raw `{ type: 'MODIFY_COUNTER', payload: {...} }` object literals when a DSL builds a built-in engine action — they give compile-time payload checking + autocomplete. `GameAction.payload` stays deliberately loose (`Record<string, unknown>`) so the queue/delta can carry arbitrary DSL actions; the constructors narrow at the boundary.

`shared.ts`, the engine internals, and the `dsls/hearthstone/` files are all fully converted — every built-in engine action is built via a constructor (DSL-specific actions like `DAMAGE_TARGET`/`RANDOM_BOLT` stay as literals since they have no constructor). Built-in action names are reserved — `validateDsl` rejects a DSL `gameAction` that collides with one (`RESERVED_ACTION_TYPES`, now in `src/engine/actions.ts` alongside `engineActionRegistry`). See [[rng-design]] for the `generateRandom`/`_random` pattern.

**Action provenance / rules enforcement.** Guards receive a third arg `context: ActionContext` with `origin: 'external' | 'internal'`. `dispatch` tags the root action `external` (player/UI input) and every engine-enqueued action `internal`. Effect-only actions (`DESTROY_ENTITY`, `DAMAGE_TARGET`, `RANDOM_BOLT`, `RESOLVE_RANDOM_BOLT`, `DISCARD_RANDOM_CARD`) use the `internalOnly` guard (from `game/actions.ts`) to refuse direct dispatch — compose it first in a larger guard, or use `guard: internalOnly` alone. Two-arg guards remain valid (backward compatible). This is how the engine enforces "destruction/damage only happen as a consequence, never as a player move."
