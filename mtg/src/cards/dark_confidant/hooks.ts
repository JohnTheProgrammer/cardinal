/** Bespoke hooks for dark_confidant — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, getCardBehavior, revealEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, manaValue } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                greatness: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        if (!top) return [];
                        const mv = manaValue(getCardBehavior(getMtgDsl(), top));
                        return [
                            revealEntity({ entityIds: [top.id], toPlayers: 'all' }),
                            moveEntity({ entityId: top.id, toField: 'hand', toPlayerId: controller }),
                            // The public reveal is momentary — the card then sits
                            // in (private) hand, so retract it or it stays known
                            // to every player forever (a standing leak).
                            concealEntity({ entityIds: [top.id] }),
                            ...(mv > 0 ? [modifyCounter({ counterId: 'health', playerId: controller, operation: 'add', value: -mv })] : []),
                        ];
                    },
                },
            };
