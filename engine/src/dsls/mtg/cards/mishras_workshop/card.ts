import { MtgCardDef } from '../../types.js';

export const mishras_workshop = {
            id: 'mishras_workshop', name: "Mishra's Workshop", types: ['land'],
            text: '{T}: Add {C}{C}{C}. Spend this mana only to cast artifact spells.',
            manaAbilities: {
                forge: { produces: 'CCC', restriction: 'artifact' },
            },
        } satisfies MtgCardDef;
