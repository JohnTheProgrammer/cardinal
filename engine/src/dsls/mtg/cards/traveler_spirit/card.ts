import { MtgCardDef } from '../../types.js';

/** Doomed Traveler's afterlife: a 1/1 white Spirit with flying. */
export const traveler_spirit = {
            id: 'traveler_spirit', name: 'Spirit', types: ['creature'], isToken: true,
            art: 'doomed_traveler',
            text: 'Flying',
            colors: ['W'], subtypes: ['Spirit'], power: 1, toughness: 1, flying: true,
        } satisfies MtgCardDef;
