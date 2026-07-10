import { MtgCardDef } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const yavimaya_cradle_of_growth = {
            id: 'yavimaya_cradle_of_growth', name: 'Yavimaya, Cradle of Growth', types: ['land'], supertypes: ['Legendary'],
            text: 'Each land is a Forest in addition to its other land types.',
            staticAbilities: ['forestify'],
            manaAbilities: {},
            modifiers: {
                forestify: {
                    aura: true,
                    matchTarget: (state, _source, target) => currentTypes(state, target).includes('land'),
                    modifySubtypes: (subtypes) => subtypes.includes('Forest') ? subtypes : [...subtypes, 'Forest'],
                },
            },
        } satisfies MtgCardDef;
