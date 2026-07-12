/** Bespoke hooks for food_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                eat: {
                    name: 'Food: gain 3 life', manaCost: '2', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        gainLife(state, instance.counters!.controller as string, 3),
                },
            };
