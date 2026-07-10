import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const super_shredder = {
            id: 'super_shredder', name: 'Super Shredder', types: ['creature'], manaCost: '1B',
            text: 'Menace. Whenever another permanent leaves the battlefield, put a +1/+1 counter on Super Shredder.',
            supertypes: ['Legendary'], subtypes: ['Mutant', 'Ninja', 'Human'], power: 1, toughness: 1, menace: true,
            triggers: {
                scavenge: {
                    on: 'LEFT_BATTLEFIELD',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) === self.id) return [];
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
