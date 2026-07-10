import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, mintEmblem, postChoice, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Jaya, Fiery Negotiator — {2}{R}{R} Legendary Planeswalker, loyalty 4.
         *   +1: Create a 1/1 red Monk creature token with prowess.
         *   −1: Exile the top two cards of your library. Choose one of them.
         *       You may play that card this turn.        (impulse machinery!)
         *   −2: Choose target creature an opponent controls. Whenever you
         *       attack this turn, Jaya deals damage equal to the number of
         *       attacking creatures to that creature.    (self-expiring mark)
         *   −8: You get an emblem: "Whenever you cast a red instant or sorcery
         *       spell, copy it twice. You may choose new targets for the
         *       copies." (Copies are real stack tokens; a copy_retarget
         *       choice per copy offers the new targets.)
         */
export const jaya_fiery_negotiator = {
            id: 'jaya_fiery_negotiator', name: 'Jaya, Fiery Negotiator', types: ['planeswalker'], manaCost: '2RR',
            text: '+1: Create a 1/1 red Monk creature token with prowess. −1: Exile the top two cards of your library. Choose one of them. You may play that card this turn. −2: Choose target creature. When you next attack this turn, Jaya deals damage equal to the number of attacking creatures to it. −8: You get an emblem with "Whenever you cast a red instant or sorcery spell, copy it twice. You may choose new targets for the copies."',
            supertypes: ['Legendary'], subtypes: ['Jaya'], loyalty: 4,
            triggers: {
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
            },
            abilities: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
