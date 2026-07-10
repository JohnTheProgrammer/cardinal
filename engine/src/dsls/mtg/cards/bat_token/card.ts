import { MtgCardDef } from '../../types.js';

export const bat_token = {
            id: 'bat_token', name: 'Bat', types: ['creature'], isToken: true,
            text: 'Flying', colors: ['B'], subtypes: ['Bat'], power: 1, toughness: 1, flying: true,
        } satisfies MtgCardDef;
