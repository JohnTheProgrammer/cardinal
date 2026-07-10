// Typed facade over the engine's zone/counter write-constructors. The engine's
// `moveEntity`/`placeEntity`/`modifyCounter` accept any `string` for `toField` /
// `counterId` (and any value), since they can't know a game's zones or its
// id→type map — so a producer typo like `toField: 'feild'` / `counterId:
// 'priorty'`, or a wrong-typed value (a string into a number counter), would
// silently misroute/corrupt with no error, while the READ side
// (`state.fields.field`, `state.counters.priority`) is fully checked against
// GAFields/GACounters. These wrappers bind those key params to
// `keyof GAFields`/`keyof GACounters` and (via typedModifyCounter) bind the
// counter value to that counter's scalar type, closing that asymmetry: GA modules
// import these instead of the raw engine constructors, so a bad zone/counter name
// or value is a COMPILE error. See shared.ts's typedModifyCounter for the value
// rationale. (Entity-counter keys have no interface to check against, so
// `modifyEntityCounter` stays imported straight from the engine.)
import { moveEntity as _moveEntity, placeEntity as _placeEntity } from '../../engine/index.js';
import { MoveEntityPayload, PlaceEntityPayload } from '../../engine/actions.js';
import { GameAction } from '../../engine/types.js';
import { typedModifyCounter } from '../shared.js';
import { GAFields, GACounters } from './types.js';

type Field = keyof GAFields & string;

export const moveEntity = (payload: MoveEntityPayload<Field>, playerId?: string): GameAction =>
    _moveEntity(payload, playerId);

export const placeEntity = (payload: PlaceEntityPayload<Field>, playerId?: string): GameAction =>
    _placeEntity(payload, playerId);

/** Counter writes typed by counter id AND per-id value — see typedModifyCounter. */
export const modifyCounter = typedModifyCounter<GACounters>();
