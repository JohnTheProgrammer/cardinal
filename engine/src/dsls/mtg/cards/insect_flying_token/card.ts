import { MtgCardDef } from '../../types.js';

export const insect_flying_token = {
            id: 'insect_flying_token', name: 'Insect', types: ['creature'], isToken: true,
            text: 'Flying', colors: ['W'], subtypes: ['Insect'], power: 2, toughness: 1, flying: true,
        } satisfies MtgCardDef;
