import { MtgCardDef } from '../../types.js';

export const golem_trample_token = {
            id: 'golem_trample_token', name: 'Golem', types: ['artifact', 'creature'], isToken: true,
            colors: [], subtypes: ['Golem'], power: 3, toughness: 3, trample: true,
        } satisfies MtgCardDef;
