/** Bespoke hooks for get_lost — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, destroyPermanent, isCreatureNow, mintCreatureTokens } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield') return 'Target a creature, enchantment, or planeswalker.';
                const t = currentTypes(state, loc.entity as MtgCardInstance);
                return isCreatureNow(state, loc.entity as MtgCardInstance) || t.includes('enchantment') || t.includes('planeswalker')
                    ? true : 'Target a creature, enchantment, or planeswalker.';
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                return [
                    ...destroyPermanent(state, targets[0]!),
                    ...mintCreatureTokens(state, 'map_token', loc.playerId!, 2),
                ];
            };
