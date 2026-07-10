import { MtgCardDef } from '../../types.js';

export const treasure_token = {
            id: 'treasure_token', name: 'Treasure', types: ['artifact'], isToken: true,
            text: '{T}, Sacrifice this token: Add one mana of any color.', subtypes: ['Treasure'],
            manaAbilities: {
                w: { produces: 'W', sacrificeSource: true }, u: { produces: 'U', sacrificeSource: true },
                b: { produces: 'B', sacrificeSource: true }, r: { produces: 'R', sacrificeSource: true },
                g: { produces: 'G', sacrificeSource: true },
            },
        } satisfies MtgCardDef;
