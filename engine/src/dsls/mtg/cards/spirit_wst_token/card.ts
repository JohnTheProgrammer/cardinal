import { MtgCardDef } from '../../types.js';

export const spirit_wst_token = {
            id: 'spirit_wst_token', name: 'Spirit', types: ['creature'], isToken: true,
            text: "This token can't block or be blocked by non-Spirit creatures.",
            colors: [], subtypes: ['Spirit'], power: 1, toughness: 1,
            blockRestrictSubtype: 'Spirit',
        } satisfies MtgCardDef;
