/** Bespoke hooks for sheoldred — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                draw_tax: {
                    on: 'CARD_DRAWN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const drawer = action.payload?.playerId as string | undefined;
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!drawer || !controller) return [];
                        return drawer === controller
                            ? gainLife(state, controller, 2)
                            : [modifyCounter({ counterId: 'health', playerId: drawer, operation: 'add', value: -2 })];
                    },
                },
            };
