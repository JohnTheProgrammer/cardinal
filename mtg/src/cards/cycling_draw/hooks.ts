/** Bespoke hooks for cycling_draw — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_state, _instance, controllerId) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId } },
            ];
