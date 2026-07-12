/** Bespoke hooks for luminarch_aspirant — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                aspire: {
                    on: 'COMBAT_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('luminarch_aspirant', 'aspire'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('luminarch_aspirant', 'bless'), controller, {}, index),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                aspire: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        return t && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)
                            ? [modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 })] : [];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                bless: {
                    targeted: true,
                    name: 'Luminarch Aspirant: +1/+1 counter on which creature you control?',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <your creature> }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        return perm && isCreatureNow(state, perm) ? true : `'${t}' is not a creature you control.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('luminarch_aspirant', 'aspire'), [(answer as { target: string }).target]),
                },
            };
