import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const witch_blessed_meadow = {
            id: 'witch_blessed_meadow', name: 'Witch-Blessed Meadow', types: ['land'],
            text: "As this land enters, you may pay 3 life. If you don't, it enters tapped. {T}: Add {W}.",
            manaAbilities: { w: { produces: 'W' } },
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
