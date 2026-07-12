/** Bespoke hooks for jaya_fiery_negotiator — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, mintEmblem, postChoice, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                // The −2's delayed trigger, printed-registered but DORMANT until
                // the ability stamps ambushTarget/ambushTurn (self-expiring —
                // the impulse pattern; no cleanup sweep needed).
                ambush: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const marked = self.counters?.ambushTarget as string | undefined;
                        if (!marked || self.counters?.ambushTurn !== state.turnState.turnNumber) return [];
                        const count = ((action.payload?.attackerIds as string[] | undefined) ?? []).length;
                        if (count === 0) return [];
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: marked, amount: count, sourceId: self.id } }];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                make_monk: {
                    name: 'Jaya +1: create a Monk',
                    loyaltyCost: 1,
                    resolveEffect: (state, _instance, controllerId) =>
                        mintCreatureTokens(state, 'monk_token', controllerId),
                },
                impulse_two: {
                    name: 'Jaya −1: exile two, play one this turn',
                    loyaltyCost: -1,
                    resolveEffect: (state, instance, controllerId) => {
                        const deck = state.fields.deck[controllerId] || [];
                        const pair = deck.slice(0, 2);
                        if (pair.length === 0) return [];
                        const actions: GameAction[] = pair.map(c =>
                            moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: controllerId }));
                        if (pair.length === 1) {
                            // No decision with one card: it simply gets the permission.
                            actions.push(
                                modifyEntityCounter({ entityId: pair[0]!.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controllerId }),
                                modifyEntityCounter({ entityId: pair[0]!.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                            );
                            return actions;
                        }
                        actions.push(...postChoice(state, choiceTemplateId('jaya_fiery_negotiator', 'pick_impulse'), controllerId, {
                            first: pair[0]!.id, second: pair[1]!.id,
                        }, instance.id));
                        return actions;
                    },
                },
                mark_ambush: {
                    name: 'Jaya −2: mark a creature for the next attack',
                    loyaltyCost: -2,
                    validateTargets: targetCreature('a creature an opponent controls', { controller: 'opponent' }),
                    resolveEffect: (state, instance, _controller, targets) => {
                        const jayaId = instance.counters?.source as string;
                        if (!findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, jayaId)) return [];
                        return [
                            modifyEntityCounter({ entityId: jayaId, counterKey: 'ambushTarget', operation: 'set', value: targets[0]! }),
                            modifyEntityCounter({ entityId: jayaId, counterKey: 'ambushTurn', operation: 'set', value: state.turnState.turnNumber }),
                        ];
                    },
                },
                emblem: {
                    name: 'Jaya −8: the copy emblem',
                    loyaltyCost: -8,
                    resolveEffect: (state, _instance, controllerId) =>
                        mintEmblem(state, controllerId, 'jaya_emblem'),
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pick_impulse: {
                    name: 'Choose one of the two exiled cards to play this turn',
                    validateAnswer: (_state, choice, answer) => {
                        const pick = (answer as { play?: unknown })?.play;
                        if (pick !== choice.counters?.first && pick !== choice.counters?.second) {
                            return 'Answer must be { play: <id of one of the two exiled cards> }.';
                        }
                        return true;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => [
                        modifyEntityCounter({ entityId: (answer as { play: string }).play, counterKey: 'impulsePlayableBy', operation: 'set', value: chooserId }),
                        modifyEntityCounter({ entityId: (answer as { play: string }).play, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                    ],
                },
            };
