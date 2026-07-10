import { MtgCardDef } from '../../types.js';
import { FACE_DOWN_CREATURE_ID } from '../../utils.js';

export const face_down_creature = {
            id: FACE_DOWN_CREATURE_ID, name: '', types: ['creature'], isToken: true,
            text: '', colors: [], subtypes: [], power: 2, toughness: 2,
        } satisfies MtgCardDef;
