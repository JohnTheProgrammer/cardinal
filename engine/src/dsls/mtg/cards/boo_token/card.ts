import { MtgCardDef } from '../../types.js';

export const boo_token = {
            id: 'boo_token', name: 'Boo', types: ['creature'], isToken: true,
            text: 'Trample, haste', colors: ['R'], supertypes: ['Legendary'], subtypes: ['Hamster'],
            power: 1, toughness: 1, trample: true, haste: true,
        } satisfies MtgCardDef;
