/** Bespoke hooks for mind_stone — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                crack: {
                    name: 'Mind Stone: draw a card', manaCost: '1', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (_s, _i, controllerId, _t) => [{ type: 'DRAW_CARD', payload: { playerId: controllerId } }],
                },
            };
