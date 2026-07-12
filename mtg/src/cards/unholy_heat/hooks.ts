/** Bespoke hooks for unholy_heat — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const cardTypesInYard = new Set((state.fields.graveyard[controllerId] || [])
                    .flatMap(c => getCardBehavior(getMtgDsl(), c).types));
                const amount = cardTypesInYard.size >= 4 ? 6 : 2;
                return [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount, sourceId: instance.id } }];
            };
