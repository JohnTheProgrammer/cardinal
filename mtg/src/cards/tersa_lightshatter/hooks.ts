/** Bespoke hooks for tersa_lightshatter — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, generateRandom } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdSubsets, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                rummage: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('tersa_lightshatter', 'loot'), controller, {}, index);
                    },
                },
                raze: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const gy = state.fields.graveyard[controller] || [];
                        if (gy.length < 7) return [];
                        return [generateRandom({
                            spec: { mode: 'int', min: 0, max: gy.length - 1 },
                            then: { type: 'IMPULSE_RANDOM_GRAVEYARD', payload: { playerId: controller } },
                        })];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                loot: {
                    name: 'Tersa Lightshatter: discard up to two cards, then draw that many',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const d = (answer as { discard?: unknown })?.discard;
                        if (!Array.isArray(d) || d.length > 2 || d.some(x => typeof x !== 'string')) {
                            return 'Answer must be { discard: [up to two card ids from your hand] }.';
                        }
                        if (new Set(d).size !== d.length || !d.every(id => (state.fields.hand[chooserId] || []).some(c => c.id === id))) {
                            return 'Discards must be distinct cards from your hand.';
                        }
                        return true;
                    },
                    // `{discard: [up to two hand ids]}` — an id-array the generic soup
                    // never brews (not even the empty `{discard: []}`); enumerate every
                    // subset of size 0..min(2,|hand|).
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdSubsets(hand, 0, 2).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const ids = (answer as { discard: string[] }).discard;
                        return [
                            ...ids.map(id => ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } } as GameAction)),
                            ...(ids.length > 0 ? [{ type: 'DRAW_CARD', payload: { playerId: chooserId, count: ids.length } } as GameAction] : []),
                        ];
                    },
                },
            };
