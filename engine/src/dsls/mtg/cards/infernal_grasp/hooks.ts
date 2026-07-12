/** Bespoke hooks for infernal_grasp — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { destroyPermanent } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => [
                ...destroyPermanent(state, targets[0]!),
                modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -2 }),
            ];
