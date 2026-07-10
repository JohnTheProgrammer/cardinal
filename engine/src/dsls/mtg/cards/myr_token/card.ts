import { MtgCardDef } from '../../types.js';

export const myr_token = {
            id: 'myr_token', name: 'Myr', types: ['artifact', 'creature'], isToken: true,
            text: '', colors: [], subtypes: ['Myr'], power: 1, toughness: 1,
        } satisfies MtgCardDef;
