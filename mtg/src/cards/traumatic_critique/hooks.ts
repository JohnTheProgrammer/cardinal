/** Bespoke hooks for traumatic_critique — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                return [
                    ...(x > 0 ? [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: x, sourceId: instance.id } } as GameAction] : []),
                    { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                    ...postChoice(state, choiceTemplateId('traumatic_critique', 'toss'), controllerId, {}, instance.id),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                toss: {
                    name: 'Traumatic Critique: discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = (answer as { discard?: unknown })?.discard;
                        const need = Math.min(1, (state.fields.hand[chooserId] || []).length);
                        if (!Array.isArray(a) || a.length !== need
                            || (a as unknown[]).some(id => typeof id !== 'string'
                                || !(state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return `Answer must be { discard: [${need} card id] }.`;
                        }
                        return true;
                    },
                    // `{discard: [min(1,|hand|) hand ids]}` — an id-array the generic
                    // soup never brews; enumerate one answer per hand card (or the
                    // empty selection if the hand is empty).
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, Math.min(1, hand.length)).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        ((answer as { discard: string[] }).discard).map(id =>
                            ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                },
            };
