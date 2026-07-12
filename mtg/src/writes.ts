// Typed facade over the engine's zone/counter write-constructors — binds `toField`
// to keyof MtgFields, and (via typedModifyCounter) both `counterId` to keyof
// MtgCounters AND the counter `value` to that counter's own scalar type, so a
// mistyped zone/counter name OR a wrong-typed value (a string into a number
// counter) is a COMPILE error. The raw engine constructors accept any string /
// any value, since they can't know a game's zones or its id→type map. MTG modules
// import these instead of the engine's. See grand-archive/writes.ts for the
// zone-name rationale and shared.ts's typedModifyCounter for the value rationale.
// (Entity-counter keys have no interface, so `modifyEntityCounter` stays imported
// straight from the engine.)
import { moveEntity as _moveEntity, placeEntity as _placeEntity } from '@cardinal/engine/engine/index.js';
import { MoveEntityPayload, PlaceEntityPayload } from '@cardinal/engine/engine/actions.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { typedModifyCounter } from '@cardinal/engine/dsls/shared.js';
import { MtgFields, MtgCounters } from './types.js';

type Field = keyof MtgFields & string;

export const moveEntity = (payload: MoveEntityPayload<Field>, playerId?: string): GameAction =>
    _moveEntity(payload, playerId);

export const placeEntity = (payload: PlaceEntityPayload<Field>, playerId?: string): GameAction =>
    _placeEntity(payload, playerId);

/** Counter writes typed by counter id AND per-id value — see typedModifyCounter. */
export const modifyCounter = typedModifyCounter<MtgCounters>();
