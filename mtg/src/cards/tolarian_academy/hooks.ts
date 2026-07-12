/** Bespoke hooks for tolarian_academy — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

export const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = {
                u: {
                    produces: 'U',
                    producesDynamic: (state, controllerId) => 'U'.repeat(
                        (state.fields.battlefield[controllerId] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('artifact')).length),
                },
            };
