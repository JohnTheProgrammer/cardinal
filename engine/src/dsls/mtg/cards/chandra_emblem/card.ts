import { MtgCardDef, MtgCardInstance, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { anyTargetAnswer, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const chandra_emblem = {
            id: 'chandra_emblem', name: 'Emblem — Chandra', types: ['emblem'],
            text: 'Whenever you cast a spell, this emblem deals 5 damage to any target.',
            triggers: {
                pyre: {
                    on: 'SPELL_CAST',
                    handle: (state, self, action, index) => {
                        const owner = (self as MtgCardInstance).owner as string | undefined;
                        if (!owner || action.playerId !== owner) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('chandra_emblem', 'blaze'), self.id, owner, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('chandra_emblem', 'aim'), owner, {}, index),
                        ];
                    },
                },
            },
            abilities: {
                blaze: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t || !anyTargetAnswer(state, t)) return [];
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 5, sourceId: instance.counters?.source } }];
                    },
                },
            },
            choices: {
                aim: {
                    targeted: true,
                    name: 'Chandra emblem: 5 damage to any target',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target }.';
                        return anyTargetAnswer(state, t) ? true : `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('chandra_emblem', 'blaze'), [(answer as { target: string }).target]),
                },
            },
        } satisfies MtgCardDef;
