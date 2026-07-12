/** Bespoke hooks for emberheart_challenger — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { becameTargeted, emberheartProwess, expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                prowess: emberheartProwess.trigger,
                valiant: {
                    on: ['SPELL_CAST', 'ACTIVATE_ABILITY'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // Valiant: targeted by a spell/ability YOU control, first time each turn.
                        if (becameTargeted(state, self, action, { by: 'you' }).length === 0) return [];
                        if (((self.counters?.['activations_valiant'] as number | undefined) ?? 0) >= 1) return [];
                        const actions: GameAction[] = [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'activations_valiant', operation: 'add', value: 1 }),
                        ];
                        const top = (state.fields.deck[controller] || [])[0];
                        if (top) {
                            actions.push(
                                modifyEntityCounter({ entityId: top.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                                modifyEntityCounter({ entityId: top.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                                moveEntity({ entityId: top.id, toField: 'exile', toPlayerId: controller }),
                            );
                        }
                        return actions;
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = { prowess: emberheartProwess.ability };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = { prowess_buff: emberheartProwess.modifier };
