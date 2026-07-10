import { MtgCardDef } from '../../types.js';

export const thopter_token = {
            id: 'thopter_token', name: 'Thopter', types: ['artifact', 'creature'], isToken: true,
            text: 'Flying', colors: ['U'], subtypes: ['Thopter'], power: 1, toughness: 1, flying: true,
        } satisfies MtgCardDef;
