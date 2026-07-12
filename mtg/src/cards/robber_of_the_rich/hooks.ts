/** Bespoke hooks for robber_of_the_rich — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                heist: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const defender = state.players.find(p => p !== controller);
                        if (!defender) return [];
                        // Intervening-if, checked on the trigger. The specific card
                        // to steal is deferred to the ability's resolution below.
                        if ((state.fields.hand[defender] || []).length <= (state.fields.hand[controller] || []).length) return [];
                        if (!((state.fields.deck[defender] || [])[0])) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('robber_of_the_rich', 'heist'), self.id, controller, [], index);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                heist: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const controller = instance.counters?.controller as string | undefined;
                        if (!controller) return [];
                        const defender = state.players.find(p => p !== controller);
                        if (!defender) return [];
                        // Read the library top NOW (resolution), so sibling firings
                        // take successive cards instead of colliding on one.
                        const top = (state.fields.deck[defender] || [])[0];
                        if (!top) return [];
                        return [
                            modifyEntityCounter({ entityId: top.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                            modifyEntityCounter({ entityId: top.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                            // Owner's (defender's) exile pile — the impulsePlayableBy stamp
                            // lets Robber's controller cast it across the owner boundary.
                            moveEntity({ entityId: top.id, toField: 'exile', toPlayerId: defender }),
                        ];
                    },
                },
            };
