/** Bespoke hooks for seasoned_pyromancer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                kindling: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('seasoned_pyromancer', 'kindle'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                kindle: {
                    name: 'Seasoned Pyromancer: discard two cards',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const d = (answer as { discard?: unknown })?.discard;
                        const hand = state.fields.hand[chooserId] || [];
                        const need = Math.min(2, hand.length);
                        if (!Array.isArray(d) || d.length !== need || d.some(x => typeof x !== 'string')) {
                            return `Answer must be { discard: [${need} card id(s) from your hand] }.`;
                        }
                        if (new Set(d).size !== d.length || !d.every(id => hand.some(c => c.id === id))) {
                            return 'Discards must be distinct cards from your hand.';
                        }
                        return true;
                    },
                    // `{discard: [min(2,|hand|) distinct hand ids]}` — an id-array the
                    // generic soup never brews; enumerate the combination space.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, Math.min(2, hand.length)).map(discard => ({ discard }));
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const ids = (answer as { discard: string[] }).discard;
                        const hand = state.fields.hand[chooserId] || [];
                        const nonland = ids.filter(id => {
                            const c = hand.find(x => x.id === id);
                            return c && !getCardBehavior(getMtgDsl(), c).types.includes('land');
                        }).length;
                        return [
                            ...ids.map(id => ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                            { type: 'DRAW_CARD', payload: { playerId: chooserId, count: 2 } },
                            ...(nonland > 0 ? mintCreatureTokens(state, 'red_elemental_token', chooserId, nonland) : []),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                flashfire: {
                    name: 'Seasoned Pyromancer: create two 1/1 red Elementals',
                    manaCost: '3RR', activateFromGraveyard: true, exileSourceFromGraveyard: true,
                    resolveEffect: (state, _instance, controllerId, _t) =>
                        mintCreatureTokens(state, 'red_elemental_token', controllerId, 2),
                },
            };
