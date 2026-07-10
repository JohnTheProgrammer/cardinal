import { MtgCardDef } from '../../types.js';

export const samurai_token = {
            id: 'samurai_token', name: 'Samurai', types: ['creature'], isToken: true,
            text: 'Vigilance', colors: ['W'], subtypes: ['Samurai'], power: 2, toughness: 2, vigilance: true,
        } satisfies MtgCardDef;
