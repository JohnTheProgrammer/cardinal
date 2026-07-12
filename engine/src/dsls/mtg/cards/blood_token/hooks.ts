/** Bespoke hooks for blood_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                bleed: {
                    name: 'Blood: discard a card, draw a card', manaCost: '1', tapCost: true,
                    costComponents: { discard: { count: 1 } }, sacrificeSourceCost: true,
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } },
                    ],
                },
            };
