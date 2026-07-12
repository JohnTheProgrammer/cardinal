/** Bespoke hooks for everflowing_chalice — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = {
                chalice: {
                    produces: 'C',
                    producesDynamic: (state, controllerId) => {
                        const self = (state.fields.battlefield[controllerId] || []).find(c => c.entityId === 'everflowing_chalice');
                        return 'C'.repeat((self?.counters?.charge as number | undefined) ?? 0);
                    },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                charge_up: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const kicks = (self.counters?.x as number | undefined) ?? 0;
                        return kicks > 0 ? [modifyEntityCounter({ entityId: self.id, counterKey: 'charge', operation: 'add', value: kicks })] : [];
                    },
                },
            };
