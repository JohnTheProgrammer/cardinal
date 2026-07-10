import { MtgCardDef } from '../../types.js';

export const eldrazi_spawn_token = {
            id: 'eldrazi_spawn_token', name: 'Eldrazi Spawn', types: ['creature'], isToken: true,
            text: 'Sacrifice this token: Add {C}.', colors: [], subtypes: ['Eldrazi', 'Spawn'], power: 0, toughness: 1,
            manaAbilities: {
                c: { produces: 'C', sacrificeSource: true, noTap: true },
            },
        } satisfies MtgCardDef;
