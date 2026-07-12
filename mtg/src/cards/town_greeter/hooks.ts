/** Bespoke hooks for town_greeter — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };
