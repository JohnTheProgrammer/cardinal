/** Bespoke hooks for griselbrand — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                feast: {
                    name: 'Griselbrand: pay 7 life, draw seven cards', text: 'Pay 7 life: Draw seven cards.',
                    costComponents: { life: 7 },
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: (instance.counters?.controller as string), count: 7 } },
                    ],
                },
            };
