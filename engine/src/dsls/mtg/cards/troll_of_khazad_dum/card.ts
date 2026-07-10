import { MtgCardDef } from '../../types.js';

/** Troll of Khazad-dûm — parametric menace (minBlockers def-data,
         *  validated where menace is) + swampcycling. */
export const troll_of_khazad_dum = {
            id: 'troll_of_khazad_dum', name: 'Troll of Khazad-dûm', types: ['creature'], manaCost: '5B',
            text: "This creature can't be blocked except by three or more creatures.\nSwampcycling {1}",
            subtypes: ['Troll'], power: 6, toughness: 5, minBlockers: 3,
            cycling: { cost: '1', search: { subtypes: ['Swamp'] } },
        } satisfies MtgCardDef;
