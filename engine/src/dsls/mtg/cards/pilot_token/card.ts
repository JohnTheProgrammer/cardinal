import { MtgCardDef } from '../../types.js';

export const pilot_token = {
            id: 'pilot_token', name: 'Pilot', types: ['creature'], isToken: true,
            text: 'This token crews Vehicles as though its power were 2 greater.', colors: [],
            subtypes: ['Pilot'], power: 1, toughness: 1, crewBonus: 2,
        } satisfies MtgCardDef;
