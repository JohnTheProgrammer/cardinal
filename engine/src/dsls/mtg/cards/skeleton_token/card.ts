import { MtgCardDef } from '../../types.js';

/** Skeleton token (Gut): 4/1 black, menace. */
export const skeleton_token = {
            id: 'skeleton_token', name: 'Skeleton', types: ['creature'], isToken: true,
            art: 'gut_true_soul_zealot',
            text: 'Menace',
            colors: ['B'], subtypes: ['Skeleton'], power: 4, toughness: 1, menace: true,
        } satisfies MtgCardDef;
