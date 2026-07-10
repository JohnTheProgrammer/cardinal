import { MtgCardDef } from '../../types.js';

export const lotus_petal = {
            id: 'lotus_petal', name: 'Lotus Petal', types: ['artifact'], manaCost: '0',
            text: '{T}, Sacrifice Lotus Petal: Add one mana of any color.',
            manaAbilities: {
                w: { produces: 'W', sacrificeSource: true }, u: { produces: 'U', sacrificeSource: true },
                b: { produces: 'B', sacrificeSource: true }, r: { produces: 'R', sacrificeSource: true },
                g: { produces: 'G', sacrificeSource: true },
            },
        } satisfies MtgCardDef;
