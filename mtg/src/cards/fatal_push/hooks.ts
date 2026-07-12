/** Bespoke hooks for fatal_push — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent, manaValue } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                // Revolt is checked as the spell RESOLVES (intervening
                // permanents leaving count — the LEFT_BATTLEFIELD counter).
                const revolt = (state.counters.permanents_left_this_turn[controllerId] ?? 0) > 0;
                const mv = manaValue(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance));
                return mv <= (revolt ? 4 : 2) ? destroyPermanent(state, targets[0]!) : [];
            };
