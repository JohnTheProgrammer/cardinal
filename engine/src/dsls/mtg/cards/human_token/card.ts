import { MtgCardDef } from '../../types.js';

export const human_token = {
            id: 'human_token', name: 'Human', types: ['creature'], isToken: true,
            text: '', colors: ['W'], subtypes: ['Human'], power: 1, toughness: 1,
        } satisfies MtgCardDef;
