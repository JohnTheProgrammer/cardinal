import { MtgCardDef } from '../../types.js';

export const hero_token = {
            id: 'hero_token', name: 'Hero', types: ['creature'], isToken: true,
            text: '', colors: [], subtypes: ['Hero'], power: 1, toughness: 1,
        } satisfies MtgCardDef;
