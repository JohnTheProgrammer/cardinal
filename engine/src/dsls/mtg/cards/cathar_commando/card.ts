import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, destroyPermanent } from '../../utils.js';

export const cathar_commando = {
            id: 'cathar_commando', name: 'Cathar Commando', types: ['creature'], manaCost: '1W',
            text: 'Flash. {1}, Sacrifice this creature: Destroy target artifact or enchantment.',
            subtypes: ['Human', 'Soldier'], power: 3, toughness: 1,
            validateCast: () => true, // Flash
            abilities: {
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
            },
        } satisfies MtgCardDef;
