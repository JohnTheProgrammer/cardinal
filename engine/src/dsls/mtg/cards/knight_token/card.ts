import { MtgCardDef } from '../../types.js';

/** Human Knight token (Forth Eorlingas!): 2/2 red, trample + haste. */
export const knight_token = {
            id: 'knight_token', name: 'Human Knight', types: ['creature'], isToken: true,
            art: 'forth_eorlingas',
            text: 'Trample, haste',
            colors: ['R'], subtypes: ['Human', 'Knight'], power: 2, toughness: 2, trample: true, haste: true,
        } satisfies MtgCardDef;
