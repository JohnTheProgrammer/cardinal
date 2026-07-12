/** Bespoke hooks for gush — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

            // ONE chained draw (payload.count) — sibling DRAW_CARDs would read
            // the same top card (the simultaneity law, spec §4.1a).
export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_state, _i, controllerId) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
            ];
