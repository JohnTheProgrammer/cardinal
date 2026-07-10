import { MtgCardDef } from '../../types.js';

export const cat_token = {
            id: 'cat_token', name: 'Cat', types: ['creature'], isToken: true,
            text: '', colors: ['G'], subtypes: ['Cat'], power: 2, toughness: 2,
        } satisfies MtgCardDef;
