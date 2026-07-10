import { MtgCardDef } from '../../types.js';

export const ally_token = {
            id: 'ally_token', name: 'Ally', types: ['creature'], isToken: true,
            text: '', colors: ['W'], subtypes: ['Ally'], power: 1, toughness: 1,
        } satisfies MtgCardDef;
