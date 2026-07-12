/** Bespoke hooks for nights_whisper — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_s, _i, controllerId, _t) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -2 }),
            ];
