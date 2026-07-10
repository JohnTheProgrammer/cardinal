import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

export const gaeas_cradle = {
            id: 'gaeas_cradle', name: "Gaea's Cradle", types: ['land'], supertypes: ['Legendary'],
            text: '{T}: Add {G} for each creature you control.',
            manaAbilities: {
                g: {
                    produces: 'G',
                    producesDynamic: (state, controllerId) => 'G'.repeat(
                        (state.fields.battlefield[controllerId] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')).length),
                },
            },
        } satisfies MtgCardDef;
