import { MtgCardDef } from '../../types.js';
import { artifactsControlled } from '../shared/builders.js';

/** Urza's Construct token — a 0/0 with a characteristic-defining "+1/+1
         *  for each artifact you control" (the `power_cda` shape, additive at
         *  layer 7c; counts ITSELF, so it's at least 1/1). */
export const urza_construct_token = {
            id: 'urza_construct_token', name: 'Construct', types: ['artifact', 'creature'], isToken: true,
            text: 'This token gets +1/+1 for each artifact you control.',
            colors: [], subtypes: ['Construct'], power: 0, toughness: 0,
            staticAbilities: ['artifact_cda'],
            modifiers: {
                artifact_cda: {
                    layer: '7c',
                    calculatePower: (base, state, target) => base + artifactsControlled(state, target),
                    calculateToughness: (base, state, target) => base + artifactsControlled(state, target),
                },
            },
        } satisfies MtgCardDef;
