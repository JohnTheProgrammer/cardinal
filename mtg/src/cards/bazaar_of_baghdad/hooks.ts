/** Bespoke hooks for bazaar_of_baghdad — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                bazaar: {
                    name: 'Bazaar of Baghdad: draw two, discard three', tapCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                        ...postChoice(state, choiceTemplateId('bazaar_of_baghdad', 'discard'), controllerId, {}, instance.id),
                    ],
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                discard: {
                    name: 'Bazaar of Baghdad: discard three cards',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = (answer as { discard?: unknown })?.discard;
                        const need = Math.min(3, (state.fields.hand[chooserId] || []).length);
                        if (!Array.isArray(a) || a.length !== need || new Set(a).size !== a.length
                            || (a as unknown[]).some(id => typeof id !== 'string'
                                || !(state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return `Answer must be { discard: [${need} distinct card id(s)] }.`;
                        }
                        return true;
                    },
                    // `{discard: [3 distinct hand ids]}` — an id-array the generic soup
                    // never brews; enumerate C(hand, min(3, |hand|)) so the discarding
                    // seat has legal offers.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, Math.min(3, hand.length)).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        ((answer as { discard: string[] }).discard).map(id =>
                            ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                },
            };
