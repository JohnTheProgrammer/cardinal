import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { mintCreatureTokens, postChoice, sagaTriggers } from '../../utils.js';

export const fable_of_the_mirror_breaker = {
            id: 'fable_of_the_mirror_breaker', name: 'Fable of the Mirror-Breaker', types: ['enchantment'], manaCost: '2R',
            text: 'I — Create a 2/2 red Goblin Shaman token with "Whenever this token attacks, create a Treasure token." II — You may discard up to two cards. If you do, draw that many. III — Exile this Saga, then return it transformed. // Reflection of Kiki-Jiki.',
            subtypes: ['Saga'],
            triggers: sagaTriggers({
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
            }),
            choices: {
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
            },
        } satisfies MtgCardDef;
