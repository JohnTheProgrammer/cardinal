import { MtgCardDef } from '../../types.js';

/** Baloth Prime's token: a 4/4 green Beast (enters tapped per its maker). */
export const beast_token_44 = {
            id: 'beast_token_44', name: 'Beast', types: ['creature'], isToken: true,
            text: '', colors: ['G'], subtypes: ['Beast'], power: 4, toughness: 4,
        } satisfies MtgCardDef;
