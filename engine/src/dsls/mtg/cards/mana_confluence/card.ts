import { MtgCardDef } from '../../types.js';

export const mana_confluence = {
            id: 'mana_confluence', name: 'Mana Confluence', types: ['land'],
            text: '{T}, Pay 1 life: Add one mana of any color.',
            manaAbilities: {
                w: { produces: 'W', lifeCost: 1 }, u: { produces: 'U', lifeCost: 1 }, b: { produces: 'B', lifeCost: 1 },
                r: { produces: 'R', lifeCost: 1 }, g: { produces: 'G', lifeCost: 1 },
            },
        } satisfies MtgCardDef;
