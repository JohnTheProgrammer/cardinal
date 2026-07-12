import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { equipmentDef } from '../shared/builders.js';

export const skullclamp = equipmentDef({
            id: 'skullclamp', name: 'Skullclamp', manaCost: '1', equipCost: '1',
            text: 'Equipped creature gets +1/-1. Whenever equipped creature dies, draw two cards. Equip {1}',
            power: 1, toughness: -1,
            triggers: {
                harvest: {
                    on: 'CREATURE_DIED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if ((action.payload?.entityId as string | undefined) !== self.counters?.attachedTo) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? [{ type: 'DRAW_CARD', payload: { playerId: controller, count: 2 } }] : [];
                    },
                },
            },
        });
