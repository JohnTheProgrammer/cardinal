/** Bespoke hooks for profts_eidetic_memory — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                study: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return [
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                            addEffect({ effect: {
                                instanceId: `no_max_hand_${self.id}`,
                                sourceInstanceId: self.id,
                                sourceTemplateId: 'profts_eidetic_memory',
                                kind: 'permission', key: 'no_max_hand', order: 0,
                                targetId: controller,
                            } }),
                        ];
                    },
                },
                recall: {
                    on: 'COMBAT_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        if ((state.counters.cards_drawn_this_turn[controller] ?? 0) <= 1) return [];
                        if (!(state.fields.battlefield[controller] || []).some(c => isCreatureNow(state, c))) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('profts_eidetic_memory', 'sketch'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('profts_eidetic_memory', 'aim'), controller, {}, index),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    targeted: true,
                    name: "Proft's Eidetic Memory: +1/+1 counters on which creature you control?",
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature you control> }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        return perm && isCreatureNow(state, perm) ? true : `'${t}' is not a creature you control.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('profts_eidetic_memory', 'sketch'), [(answer as { target: string }).target]),
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                sketch: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const x = Math.max(0, (state.counters.cards_drawn_this_turn[controller] ?? 0) - 1);
                        return x > 0 ? [modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: x })] : [];
                    },
                },
            };
