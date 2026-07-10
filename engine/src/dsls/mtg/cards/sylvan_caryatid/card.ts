import { MtgCardDef } from '../../types.js';

export const sylvan_caryatid = {
            id: 'sylvan_caryatid', name: 'Sylvan Caryatid', types: ['creature'], manaCost: '1G',
            text: 'Defender, hexproof. {T}: Add one mana of any color.',
            subtypes: ['Plant'], power: 0, toughness: 3, defender: true, hexproof: true,
            manaAbilities: {
                w: { produces: 'W' }, u: { produces: 'U' }, b: { produces: 'B' }, r: { produces: 'R' }, g: { produces: 'G' },
            },
        } satisfies MtgCardDef;
