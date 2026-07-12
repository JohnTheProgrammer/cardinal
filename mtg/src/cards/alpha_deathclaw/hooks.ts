/** Bespoke hooks for alpha_deathclaw — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { destroyPermanent, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                maul_enter: {
                    on: 'PERMANENT_ENTERED',
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('alpha_deathclaw', 'maul'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('alpha_deathclaw', 'maul_target'), controller, {}, `${self.id}_${index}`),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                monstrosity: {
                    name: 'Alpha Deathclaw: Monstrosity 4', manaCost: '5BG',
                    activationCondition: (_state, source) =>
                        source.counters?.monstrous === true ? 'Alpha Deathclaw is already monstrous.' : true,
                    resolveEffect: (state, instance, controllerId) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield' || (loc.entity as MtgCardInstance).counters?.monstrous === true) return []; // re-check "isn't monstrous"
                        return [
                            modifyEntityCounter({ entityId: source, counterKey: 'monstrous', operation: 'set', value: true }),
                            modifyEntityCounter({ entityId: source, counterKey: 'plus1', operation: 'add', value: 4 }),
                            // "becomes monstrous" → the same maul, disambiguated by this ability's instance id.
                            ...mintAbilityOnStack(state, abilityTemplateId('alpha_deathclaw', 'maul'), source, controllerId, [], instance.id, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('alpha_deathclaw', 'maul_target'), controllerId, {}, `${source}_${instance.id}`),
                        ];
                    },
                },
                maul: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        return t && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) ? destroyPermanent(state, t) : [];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                maul_target: {
                    targeted: true,
                    name: 'Alpha Deathclaw: destroy target permanent',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <permanent id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' ? true : `'${t}' is not a permanent on the battlefield.`;
                    },
                    enumerateAnswers: (state) => state.players.flatMap(p => (state.fields.battlefield[p] || []).map(c => ({ target: c.id }))),
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('alpha_deathclaw', 'maul'), [(answer as { target: string }).target]),
                },
            };
