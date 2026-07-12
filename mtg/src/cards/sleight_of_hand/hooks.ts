/** Bespoke hooks for sleight_of_hand — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId) => {
                const deck = state.fields.deck[controllerId] || [];
                if (deck.length === 0) return [];
                if (deck.length === 1) {
                    return [moveEntity({ entityId: deck[0]!.id, toField: 'hand', toPlayerId: controllerId })];
                }
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: 2, toPlayers: [controllerId] }),
                    ...postChoice(state, choiceTemplateId('sleight_of_hand', 'pick'), controllerId, {
                        first: deck[0]!.id, second: deck[1]!.id,
                    }, instance.id),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pick: {
                    name: 'Put one of the top two cards into your hand (the other goes to the bottom)',
                    validateAnswer: (_state, choice, answer) => {
                        const toHand = (answer as { toHand?: unknown })?.toHand;
                        if (toHand !== choice.counters?.first && toHand !== choice.counters?.second) {
                            return 'Answer must be { toHand: <id of one of the two looked-at cards> }.';
                        }
                        return true;
                    },
                    resolveChoice: (_state, choice, answer, chooserId) => {
                        const first = choice.counters!.first as string;
                        const second = choice.counters!.second as string;
                        const toHand = (answer as { toHand: string }).toHand;
                        const toBottom = toHand === first ? second : first;
                        return [
                            moveEntity({ entityId: toHand, toField: 'hand', toPlayerId: chooserId }),
                            // Appending (no index) is the bottom of the library.
                            moveEntity({ entityId: toBottom, toField: 'deck', toPlayerId: chooserId }),
                            // Conceal AFTER the moves so the chooser's own delta
                            // keeps the ids they watched go their separate ways.
                            concealEntity({ entityIds: [first, second] }),
                        ];
                    },
                },
            };
