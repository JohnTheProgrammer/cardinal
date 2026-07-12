import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { destroyPermanent, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

/**
         * Alpha Deathclaw — {4}{B}{G} 6/6 Menace, trample. "When this creature
         * enters OR becomes monstrous, destroy target permanent" (the Woodfall
         * Primus targetsPending-ability + choice, shared by both triggers via a
         * `uniq` disambiguator — the ETB passes its firing index, the monstrosity
         * resolution passes its own instance id). Monstrosity 4 = a `monstrous`
         * boolean latch + four +1/+1 counters, gated so it fires once; reaching
         * it mints the same maul in the ability's own resolveEffect.
         */
export const alpha_deathclaw = {
            id: 'alpha_deathclaw', name: 'Alpha Deathclaw', types: ['creature'], manaCost: '4BG',
            text: 'Menace, trample\nWhen this creature enters or becomes monstrous, destroy target permanent.\n{5}{B}{G}: Monstrosity 4. (If this creature isn\'t monstrous, put four +1/+1 counters on it and it becomes monstrous.)',
            colors: ['B', 'G'], subtypes: ['Lizard', 'Mutant'], power: 6, toughness: 6, menace: true, trample: true,
            triggers: {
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
            },
            abilities: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
