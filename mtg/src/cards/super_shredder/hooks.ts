/** Bespoke hooks for super_shredder — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                scavenge: {
                    on: 'LEFT_BATTLEFIELD',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) === self.id) return [];
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })] : [];
                    },
                },
            };
