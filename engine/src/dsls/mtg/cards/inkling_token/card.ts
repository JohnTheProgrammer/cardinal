import { MtgCardDef } from '../../types.js';

/** Inkling token (Emeritus of Truce): 1/1 W/B flyer. */
export const inkling_token = {
            id: 'inkling_token', name: 'Inkling', types: ['creature'], isToken: true,
            art: 'emeritus_of_truce',
            text: 'Flying',
            colors: ['W', 'B'], subtypes: ['Inkling'], power: 1, toughness: 1, flying: true,
        } satisfies MtgCardDef;
