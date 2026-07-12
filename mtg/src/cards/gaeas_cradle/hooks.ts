/** Bespoke hooks for gaeas_cradle — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

export const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = {
                g: {
                    produces: 'G',
                    producesDynamic: (state, controllerId) => 'G'.repeat(
                        (state.fields.battlefield[controllerId] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')).length),
                },
            };
