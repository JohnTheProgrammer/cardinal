import { modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const everflowing_chalice = {
            id: 'everflowing_chalice', name: 'Everflowing Chalice', types: ['artifact'], manaCost: '0',
            text: 'Multikicker {2}. This artifact enters with a charge counter on it for each time it was kicked. {T}: Add {C} for each charge counter on this artifact.',
            multikicker: '2',
            manaAbilities: {
                chalice: {
                    produces: 'C',
                    producesDynamic: (state, controllerId) => {
                        const self = (state.fields.battlefield[controllerId] || []).find(c => c.entityId === 'everflowing_chalice');
                        return 'C'.repeat((self?.counters?.charge as number | undefined) ?? 0);
                    },
                },
            },
            triggers: {
                charge_up: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const kicks = (self.counters?.x as number | undefined) ?? 0;
                        return kicks > 0 ? [modifyEntityCounter({ entityId: self.id, counterKey: 'charge', operation: 'add', value: kicks })] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
