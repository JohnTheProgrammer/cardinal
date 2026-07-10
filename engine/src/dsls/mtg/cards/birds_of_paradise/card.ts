import { MtgCardDef } from '../../types.js';

export const birds_of_paradise = {
            id: 'birds_of_paradise', name: 'Birds of Paradise', types: ['creature'], manaCost: 'G',
            text: 'Flying. {T}: Add one mana of any color.',
            subtypes: ['Bird'], power: 0, toughness: 1, flying: true,
            // A CREATURE's {T} mana ability respects summoning sickness —
            // ACTIVATE_MANA_ABILITY's guard checks it (unlike lands/artifacts).
            manaAbilities: {
                w: { produces: 'W' }, u: { produces: 'U' }, b: { produces: 'B' },
                r: { produces: 'R' }, g: { produces: 'G' },
            },
        } satisfies MtgCardDef;
