import { findEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const town_greeter = {
            id: 'town_greeter', name: 'Town Greeter', types: ['creature'], manaCost: '1G',
            text: 'When this creature enters, mill four cards. You may put a land card from among them into your hand. If you put a Town card into your hand this way, you gain 2 life.',
            subtypes: ['Human', 'Citizen'], power: 1, toughness: 1,
            triggers: {
                greet: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const top = (state.fields.deck[controller] || []).slice(0, 4);
                        if (top.length === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: top.length, toPlayers: 'all' }),
                            ...postChoice(state, 'dig_bin', controller, { ids: top.map(c => c.id).join(','), filter: 'land', bonus: 'Town' }, index),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
