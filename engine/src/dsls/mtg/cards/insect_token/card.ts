import { MtgCardDef } from '../../types.js';

export const insect_token = {
            id: 'insect_token', name: 'Insect', types: ['creature'], isToken: true,
            text: '', colors: ['B', 'G'], subtypes: ['Insect'], power: 1, toughness: 1,
        } satisfies MtgCardDef;
