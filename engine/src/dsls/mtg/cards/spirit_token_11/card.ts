import { MtgCardDef } from '../../types.js';

/** 1/1 white flying Spirit (Lingering Souls' — Phantom Interference's
         *  spirit_token is the 2/2). */
export const spirit_token_11 = {
            id: 'spirit_token_11', name: 'Spirit', types: ['creature'], isToken: true,
            text: 'Flying', colors: ['W'], subtypes: ['Spirit'], power: 1, toughness: 1, flying: true,
        } satisfies MtgCardDef;
