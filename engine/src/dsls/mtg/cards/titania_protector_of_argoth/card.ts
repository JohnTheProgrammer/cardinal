import { findEntity, getBehaviorByTemplateId, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, postChoice, stampTriggerTargets } from '../../utils.js';

export const titania_protector_of_argoth = {
            id: 'titania_protector_of_argoth', name: 'Titania, Protector of Argoth', types: ['creature'], manaCost: '3GG',
            text: 'When Titania enters, return target land card from your graveyard to the battlefield. Whenever a land you control is put into a graveyard from the battlefield, create a 5/3 green Elemental creature token.',
            supertypes: ['Legendary'], subtypes: ['Elemental'], power: 5, toughness: 3,
            triggers: {
                reclaim: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const hasLand = (state.fields.graveyard[controller] || []).some(c =>
                            getCardBehavior(getMtgDsl(), c).types.includes('land'));
                        if (!hasLand) return []; // no legal target — the trigger never poses
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('titania_protector_of_argoth', 'reclaim'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('titania_protector_of_argoth', 'pick_land'), controller, {}, index),
                        ];
                    },
                },
                fallen: {
                    on: 'LEFT_BATTLEFIELD',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const p = action.payload as { fromPlayerId?: string; toField?: string; templateId?: string };
                        if (p.fromPlayerId !== controller || p.toField !== 'graveyard' || !p.templateId) return [];
                        if (!getBehaviorByTemplateId(getMtgDsl(), p.templateId).types.includes('land')) return [];
                        return mintCreatureTokens(state, 'elemental_argoth_token', controller, 1, { uniq: index });
                    },
                },
            },
            abilities: {
                reclaim: {
                    activated: false,
                    resolveEffect: (state, instance, chooserId) => {
                        const t = instance.counters?.targets as string | undefined;
                        const controller = (instance.counters?.controller as string | undefined) ?? chooserId;
                        const card = t ? (state.fields.graveyard[controller] || []).find(c => c.id === t) : undefined;
                        return card ? enterBattlefield(state, card, controller) : [];
                    },
                },
            },
            choices: {
                pick_land: {
                    name: 'Titania: return target land card from your graveyard',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <land card id in your graveyard> }.';
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        return card && getCardBehavior(getMtgDsl(), card).types.includes('land')
                            ? true : `'${t}' is not a land card in your graveyard.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('titania_protector_of_argoth', 'reclaim'), [(answer as { target: string }).target]),
                },
            },
        } satisfies MtgCardDef;
