/** Bespoke hooks for melded_moxite — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                rummage: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || (state.fields.hand[controller] || []).length === 0) return [];
                        return postChoice(state, choiceTemplateId('melded_moxite', 'rummage'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                rummage: {
                    name: 'Melded Moxite: discard a card to draw two? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { discard?: unknown })?.discard;
                        if (t === null || t === undefined) return true;
                        return typeof t === 'string' && (state.fields.hand[chooserId] || []).some(c => c.id === t)
                            ? true : 'Answer must be { discard: <hand card id> } or { discard: null }.';
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const t = (answer as { discard?: string | null }).discard;
                        if (!t) return [];
                        return [
                            { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: t } },
                            { type: 'DRAW_CARD', payload: { playerId: chooserId, count: 2 } },
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                assemble: {
                    name: 'Melded Moxite: create a tapped 2/2 Robot', manaCost: '3', sacrificeSourceCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        mintCreatureTokens(state, 'robot_2_2_token', controllerId, 1),
                },
            };
