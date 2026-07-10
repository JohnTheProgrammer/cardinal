import { MtgCardDef } from '../../types.js';

export const thopter_colorless_token = {
            id: 'thopter_colorless_token', name: 'Thopter', types: ['artifact', 'creature'], isToken: true,
            text: 'Flying', colors: [], subtypes: ['Thopter'], power: 1, toughness: 1, flying: true,
        } satisfies MtgCardDef;
