import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const soporific_springs = {
            id: 'soporific_springs', name: 'Soporific Springs', types: ['land'],
            text: "As this land enters, you may pay 3 life. If you don't, it enters tapped. {T}: Add {U}.",
            manaAbilities: { u: { produces: 'U' } },
            triggers: {
                toll: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, 'shockland_entry', controller, { land: self.id, life: 3 }, index);
                    },
                },
            },
        } satisfies MtgCardDef;
