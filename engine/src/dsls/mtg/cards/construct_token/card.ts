import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const construct_token = {
            id: 'construct_token', name: 'Construct', types: ['artifact', 'creature'], isToken: true,
            text: 'This token gets +1/+1 for each artifact you control.', subtypes: ['Construct'],
            power: 0, toughness: 0,
            staticAbilities: ['assembly'],
            modifiers: {
                assembly: {
                    calculatePower: (b, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return b + (controller ? (state.fields.battlefield[controller] || []).filter(c => currentTypes(state, c).includes('artifact')).length : 0);
                    },
                    calculateToughness: (b, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return b + (controller ? (state.fields.battlefield[controller] || []).filter(c => currentTypes(state, c).includes('artifact')).length : 0);
                    },
                },
            },
        } satisfies MtgCardDef;
