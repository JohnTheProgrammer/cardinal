import { MtgCardDef } from '../../types.js';

export const golem_vigilance_token = {
            id: 'golem_vigilance_token', name: 'Golem', types: ['artifact', 'creature'], isToken: true,
            colors: [], subtypes: ['Golem'], power: 3, toughness: 3, vigilance: true,
        } satisfies MtgCardDef;
