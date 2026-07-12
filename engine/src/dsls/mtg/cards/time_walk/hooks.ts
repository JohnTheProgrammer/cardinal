/** Bespoke hooks for time_walk — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, _t) => [
                modifyCounter({ counterId: 'extra_turns', playerId: controllerId, operation: 'add', value: 1 }),
            ];
