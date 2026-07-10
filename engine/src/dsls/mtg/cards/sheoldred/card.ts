import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const sheoldred = {
            id: 'sheoldred', name: 'Sheoldred, the Apocalypse', types: ['creature'], manaCost: '2BB',
            text: 'Deathtouch. Whenever you draw a card, you gain 2 life. Whenever an opponent draws a card, they lose 2 life.',
            supertypes: ['Legendary'], subtypes: ['Phyrexian', 'Praetor'],
            power: 4, toughness: 5, deathtouch: true,
            triggers: {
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
            },
        } satisfies MtgCardDef;
