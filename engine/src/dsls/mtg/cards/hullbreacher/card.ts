import { MtgCardDef } from '../../types.js';

export const hullbreacher = {
            id: 'hullbreacher', name: 'Hullbreacher', types: ['creature'], manaCost: '2U',
            text: "Flash. If an opponent would draw a card except the first one they draw in each of their draw steps, instead you create a Treasure token.",
            subtypes: ['Merfolk', 'Pirate'], power: 3, toughness: 2,
            validateCast: () => true, // Flash
            replacements: ['hullbreach'],
        } satisfies MtgCardDef;
