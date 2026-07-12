/** Bespoke hooks for incubator_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { transformTo } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                hatch: {
                    name: 'Incubator: transform', manaCost: '2',
                    resolveEffect: (state, instance, _c, _t) =>
                        transformTo(state, instance.counters!.source as string, 'phyrexian_token'),
                },
            };
