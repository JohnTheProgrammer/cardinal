/** Bespoke hooks for faithless_looting — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice } from '../../utils.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                flashback: {
                    name: 'Flashback {2}{R}', cost: { mana: '2R' },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Flashback casts from the graveyard.';
                    },
                },
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                ...postChoice(state, choiceTemplateId('faithless_looting', 'toss'), controllerId, {}, instance.id),
            ];

export const choices: NonNullable<MtgCardDef['choices']> = {
                toss: {
                    name: 'Faithless Looting: discard two cards',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = (answer as { discard?: unknown })?.discard;
                        const need = Math.min(2, (state.fields.hand[chooserId] || []).length);
                        if (!Array.isArray(a) || a.length !== need || new Set(a).size !== a.length
                            || (a as unknown[]).some(id => typeof id !== 'string'
                                || !(state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return `Answer must be { discard: [${need} distinct card id(s)] }.`;
                        }
                        return true;
                    },
                    // `{discard: [need distinct hand ids]}` is a multi-element-array
                    // shape the generic candidate soup never brews (it only emits
                    // single-id / null `discard` variants), so without this hook the
                    // discarding seat is offered ZERO legal SUBMIT_CHOICE answers and a
                    // seat-only client hard-stalls. The shared enumerateIdCombinations
                    // brews C(hand, need) in lexicographic order (bounded); every
                    // candidate a distinct-id array validateAnswer accepts.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, Math.min(2, hand.length)).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        ((answer as { discard: string[] }).discard).map(id =>
                            ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                },
            };
