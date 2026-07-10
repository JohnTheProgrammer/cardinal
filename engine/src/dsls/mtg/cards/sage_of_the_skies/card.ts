import { MtgCardDef } from '../../types.js';

export const sage_of_the_skies = {
            id: 'sage_of_the_skies', name: 'Sage of the Skies', types: ['creature'], manaCost: '2W',
            text: "When you cast this spell, if you've cast another spell this turn, copy this spell. Flying, lifelink.",
            subtypes: ['Human', 'Monk'], power: 2, toughness: 3, flying: true, lifelink: true,
            copyOnSecondSpell: true,
        } satisfies MtgCardDef;
