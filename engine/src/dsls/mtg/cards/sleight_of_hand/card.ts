import { concealEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Sleight of Hand — "Look at the top two cards of your library. Put one
         * of them into your hand and the other on the bottom of your library."
         * A pending choice on mid-resolution information (the criterion's
         * branch b), with the look realized as a reveal-to-self of both cards.
         * With one card in the library there is no decision — it goes to hand
         * directly (no vacuous choice); with none, the spell does nothing.
         */
export const sleight_of_hand = {
            id: 'sleight_of_hand', name: 'Sleight of Hand', types: ['sorcery'], manaCost: 'U',
            text: 'Look at the top two cards of your library. Put one of them into your hand and the other on the bottom of your library.',
            resolveEffect: (state, instance, controllerId) => {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
