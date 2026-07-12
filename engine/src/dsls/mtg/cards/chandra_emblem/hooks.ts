/** Bespoke hooks for chandra_emblem — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef, MtgCardInstance, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { anyTargetAnswer, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                blaze: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t || !anyTargetAnswer(state, t)) return [];
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 5, sourceId: instance.counters?.source } }];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
