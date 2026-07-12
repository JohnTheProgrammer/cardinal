/** Bespoke hooks for fable_of_the_mirror_breaker — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { mintCreatureTokens, postChoice, sagaTriggers } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = sagaTriggers({
                finalChapter: 3,
                transformInto: 'reflection_of_kiki_jiki',
                chapters: {
                    1: (state, self, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'goblin_shaman_token', controller, 1);
                    },
                    2: (state, self, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        if ((state.fields.hand[controller] || []).length === 0) return [];
                        return postChoice(state, choiceTemplateId('fable_of_the_mirror_breaker', 'rummage'), controller, {}, index);
                    },
                    3: () => [],
                },
            });

export const choices: NonNullable<MtgCardDef['choices']> = {
                rummage: {
                    name: 'Fable II: discard up to two cards, draw that many',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = (answer as { discard?: unknown })?.discard;
                        if (a === null || a === undefined) return true;
                        if (!Array.isArray(a) || a.length > 2 || new Set(a).size !== a.length
                            || (a as unknown[]).some(id => typeof id !== 'string'
                                || !(state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return 'Answer must be { discard: [up to two hand card ids] } or { discard: null }.';
                        }
                        return true;
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const a = (answer as { discard?: string[] | null }).discard ?? [];
                        if (a.length === 0) return [];
                        return [
                            ...a.map(id => ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                            { type: 'DRAW_CARD', payload: { playerId: chooserId, ...(a.length > 1 ? { count: a.length } : {}) } },
                        ];
                    },
                },
            };
