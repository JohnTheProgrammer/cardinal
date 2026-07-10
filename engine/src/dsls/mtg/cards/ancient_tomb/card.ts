import { MtgCardDef } from '../../types.js';

export const ancient_tomb = {
            id: 'ancient_tomb', name: 'Ancient Tomb', types: ['land'],
            text: '{T}: Add {C}{C}. This land deals 2 damage to you.',
            manaAbilities: { cc: { produces: 'CC', selfDamage: 2 } },
        } satisfies MtgCardDef;
