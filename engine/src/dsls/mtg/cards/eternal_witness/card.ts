import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { declineTriggerTargets, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const eternal_witness = {
            id: 'eternal_witness', name: 'Eternal Witness', types: ['creature'], manaCost: '1GG',
            text: 'When this creature enters, you may return target card from your graveyard to your hand.',
            subtypes: ['Human', 'Shaman'], power: 2, toughness: 1,
            triggers: {
                recall: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        if ((state.fields.graveyard[controller] || []).length === 0) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('eternal_witness', 'recall'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('eternal_witness', 'pick'), controller, {}, index),
                        ];
                    },
                },
            },
            abilities: {
                recall: {
                    activated: false,
                    resolveEffect: (state, instance, chooserId) => {
                        const t = instance.counters?.targets as string | undefined;
                        const controller = (instance.counters?.controller as string | undefined) ?? chooserId;
                        const card = t ? (state.fields.graveyard[controller] || []).find(c => c.id === t) : undefined;
                        return card ? [moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: controller })] : [];
                    },
                },
            },
            choices: {
                pick: {
                    name: 'Eternal Witness: return which card from your graveyard? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        return (state.fields.graveyard[chooserId] || []).some(c => c.id === t)
                            ? true : `'${t}' is not in your graveyard.`;
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return declineTriggerTargets(state, abilityTemplateId('eternal_witness', 'recall'));
                        return stampTriggerTargets(state, abilityTemplateId('eternal_witness', 'recall'), [t]);
                    },
                },
            },
        } satisfies MtgCardDef;
