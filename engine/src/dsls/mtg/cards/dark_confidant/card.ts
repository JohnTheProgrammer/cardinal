import { concealEntity, findEntity, getCardBehavior, revealEntity } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, manaValue } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const dark_confidant = {
            id: 'dark_confidant', name: 'Dark Confidant', types: ['creature'], manaCost: '1B',
            text: 'At the beginning of your upkeep, reveal the top card of your library and put that card into your hand. You lose life equal to its mana value.',
            subtypes: ['Human', 'Wizard'], power: 2, toughness: 1,
            triggers: {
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
            },
        } satisfies MtgCardDef;
