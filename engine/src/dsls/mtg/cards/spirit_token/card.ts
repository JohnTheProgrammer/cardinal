import { MtgCardDef } from '../../types.js';

/** The 2/2 white flying Spirit that Phantom Interference creates. */
export const spirit_token = {
            id: 'spirit_token', name: 'Spirit', types: ['creature'], isToken: true,
            art: 'phantom_interference',
            text: 'Flying',
            colors: ['W'], subtypes: ['Spirit'], power: 2, toughness: 2, flying: true,
        } satisfies MtgCardDef;
