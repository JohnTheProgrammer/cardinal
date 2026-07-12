import { addEffect, findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

/** Proft's Eidetic Memory — ETB draw; a SOURCE-anchored no_max_hand
         *  permission row (the sweep retires it when this leaves, unlike
         *  Tamiyo's permanent emblem row); combat-on-your-turn targeted
         *  counters, X re-read from cards_drawn_this_turn at resolution. */
export const profts_eidetic_memory = {
            id: 'profts_eidetic_memory', name: "Proft's Eidetic Memory", types: ['enchantment'], manaCost: '1U',
            text: "When Proft's Eidetic Memory enters, draw a card.\nYou have no maximum hand size.\nAt the beginning of combat on your turn, if you've drawn more than one card this turn, put X +1/+1 counters on target creature you control, where X is the number of cards you've drawn this turn minus one.",
            supertypes: ['Legendary'],
            triggers: {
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
            },
            choices: {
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
            },
            abilities: {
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
            },
        } satisfies MtgCardDef;
