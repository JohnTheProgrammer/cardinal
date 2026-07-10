import { MtgCardDef } from '../../types.js';

/** Drone token (Pinnacle Emissary): 1/1 colorless artifact flyer. The
         *  "can block only creatures with flying" restriction is enforced by
         *  declare_blockers via `canBlockOnlyKeyword` (same as Brazen Borrower). */
export const drone_token = {
            id: 'drone_token', name: 'Drone', types: ['artifact', 'creature'], isToken: true,
            art: 'pinnacle_emissary',
            text: 'Flying\nThis token can block only creatures with flying.',
            subtypes: ['Drone'], power: 1, toughness: 1, flying: true,
            canBlockOnlyKeyword: 'flying',
        } satisfies MtgCardDef;
