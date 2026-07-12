/** Bespoke hooks for cut_down — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, calculateToughness, destroyPermanent, targetCreature } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) => {
                const base = targetCreature('a creature on the battlefield')(state, targets, casterId);
                if (base !== true) return base;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                const perm = loc.entity as MtgCardInstance;
                if (calculatePower(state, perm) + calculateToughness(state, perm) > 5) {
                    return `'${perm.name}' has total power and toughness greater than 5.`;
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => destroyPermanent(state, targets[0]!);
