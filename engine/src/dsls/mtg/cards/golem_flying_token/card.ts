import { MtgCardDef } from '../../types.js';

export const golem_flying_token = {
            id: 'golem_flying_token', name: 'Golem', types: ['artifact', 'creature'], isToken: true,
            colors: [], subtypes: ['Golem'], power: 3, toughness: 3, flying: true,
        } satisfies MtgCardDef;
