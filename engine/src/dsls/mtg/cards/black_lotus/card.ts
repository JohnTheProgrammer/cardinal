import { MtgCardDef } from '../../types.js';

export const black_lotus = {
            id: 'black_lotus', name: 'Black Lotus', types: ['artifact'], manaCost: '0',
            text: '{T}, Sacrifice Black Lotus: Add three mana of any one color.',
            manaAbilities: {
                w: { produces: 'WWW', sacrificeSource: true }, u: { produces: 'UUU', sacrificeSource: true },
                b: { produces: 'BBB', sacrificeSource: true }, r: { produces: 'RRR', sacrificeSource: true },
                g: { produces: 'GGG', sacrificeSource: true },
            },
        } satisfies MtgCardDef;
