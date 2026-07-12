/** Bespoke hooks for cathar_commando — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, destroyPermanent } from '../../utils.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
export const abilities: NonNullable<MtgCardDef['abilities']> = {
                demolish: {
                    name: 'Cathar Commando: destroy target artifact or enchantment', manaCost: '1', sacrificeSourceCost: true,
                    validateTargets: (state, targets) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield') return 'Target an artifact or enchantment.';
                        const t = currentTypes(state, loc.entity as MtgCardInstance);
                        return t.includes('artifact') || t.includes('enchantment') ? true : 'Target an artifact or enchantment.';
                    },
                    resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
                },
            };
