import { MtgCardDef } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const urborg_tomb_of_yawgmoth = {
            id: 'urborg_tomb_of_yawgmoth', name: 'Urborg, Tomb of Yawgmoth', types: ['land'], supertypes: ['Legendary'],
            text: 'Each land is a Swamp in addition to its other land types.',
            staticAbilities: ['swampify'],
            manaAbilities: {}, // its own {T}:{B} comes from being a Swamp (CR 305.6 intrinsics)
            modifiers: {
                swampify: {
                    aura: true,
                    // EFFECTIVE types — the fold is reentrancy-guarded (a reentrant
                    // read returns printed), so "each land" honors an animated land.
                    matchTarget: (state, _source, target) => currentTypes(state, target).includes('land'),
                    modifySubtypes: (subtypes) => subtypes.includes('Swamp') ? subtypes : [...subtypes, 'Swamp'],
                },
            },
        } satisfies MtgCardDef;
