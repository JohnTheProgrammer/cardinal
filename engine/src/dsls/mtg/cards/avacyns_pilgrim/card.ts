import { MtgCardDef } from '../../types.js';

export const avacyns_pilgrim = {
            id: 'avacyns_pilgrim', name: "Avacyn's Pilgrim", types: ['creature'], manaCost: 'G',
            text: '{T}: Add {W}.', subtypes: ['Human', 'Monk'], power: 1, toughness: 1, producesMana: 'W',
        } satisfies MtgCardDef;
