import { findEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const satyr_wayfinder = {
            id: 'satyr_wayfinder', name: 'Satyr Wayfinder', types: ['creature'], manaCost: '1G',
            text: 'When this creature enters, reveal the top four cards of your library. You may put a land card from among them into your hand. Put the rest into your graveyard.',
            subtypes: ['Satyr'], power: 1, toughness: 1,
            triggers: {
                sift: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const top = (state.fields.deck[controller] || []).slice(0, 4);
                        if (top.length === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: top.length, toPlayers: 'all' }),
                            ...postChoice(state, 'dig_bin', controller, { ids: top.map(c => c.id).join(','), filter: 'land', bonus: '' }, index),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
