import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

/**
         * Monster Role — the aura token Monstrous Rage attaches: "enchanted
         * creature gets +1/+1 and has trample." An `aura: true` modifier
         * registered on entry with NO targetId; matchTarget selects whatever
         * its attachedTo counter names. Detachment and the one-Role-per-host
         * rule are SBAs.
         */
export const monster_role = {
            id: 'monster_role', name: 'Monster Role', types: ['enchantment'], isToken: true,
            art: 'monstrous_rage',
            text: 'Enchanted creature gets +1/+1 and has trample.',
            subtypes: ['Aura', 'Role'],
            staticAbilities: ['role_buff'],
            modifiers: {
                role_buff: {
                    aura: true,
                    matchTarget: (state, source, target) => {
                        const src = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id);
                        return (src?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id;
                    },
                    calculatePower: (base) => base + 1,
                    calculateToughness: (base) => base + 1,
                    grantKeywords: ['trample'],
                },
            },
        } satisfies MtgCardDef;
