/** Bespoke hooks for bloodchiefs_thirst — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptions, destroyPermanent, manaValue } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const kicked = chosenOptions(instance).includes('kicked');
                const mv = manaValue(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance));
                return kicked || mv <= 2 ? destroyPermanent(state, targets[0]!) : [];
            };
