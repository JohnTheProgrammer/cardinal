import { MtgCardDef } from '../../types.js';

export const containment_priest = {
            id: 'containment_priest', name: 'Containment Priest', types: ['creature'], manaCost: '1W',
            text: "Flash. If a nontoken creature would enter and it wasn't cast, exile it instead.",
            subtypes: ['Human', 'Cleric'], power: 2, toughness: 2,
            validateCast: () => true, // Flash
            replacements: ['containment'],
        } satisfies MtgCardDef;
