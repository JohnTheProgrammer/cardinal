import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';

export const tolarian_academy = {
            id: 'tolarian_academy', name: 'Tolarian Academy', types: ['land'], supertypes: ['Legendary'],
            text: '{T}: Add {U} for each artifact you control.',
            manaAbilities: {
                u: {
                    produces: 'U',
                    producesDynamic: (state, controllerId) => 'U'.repeat(
                        (state.fields.battlefield[controllerId] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('artifact')).length),
                },
            },
        } satisfies MtgCardDef;
