import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { currentTypes, declineTriggerTargets, destroyPermanent, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const loran_of_the_third_path = {
            id: 'loran_of_the_third_path', name: 'Loran of the Third Path', types: ['creature'], manaCost: '2W',
            text: 'Vigilance. When Loran enters, destroy up to one target artifact or enchantment. {T}: You and target opponent each draw a card.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Artificer'], power: 2, toughness: 1, vigilance: true,
            triggers: {
                dismantle: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const any = state.players.some(p => (state.fields.battlefield[p] || []).some(c => {
                            const t = currentTypes(state, c);
                            return t.includes('artifact') || t.includes('enchantment');
                        }));
                        if (!any) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('loran_of_the_third_path', 'dismantle'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('loran_of_the_third_path', 'aim'), controller, {}, index),
                        ];
                    },
                },
            },
            abilities: {
                dismantle: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        return t ? destroyPermanent(state, t) : [];
                    },
                },
                parley: {
                    name: 'Loran: you and target opponent each draw', tapCost: true,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.',
                    resolveEffect: (_s, instance, controllerId, targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                        ...(targets[0] !== controllerId ? [{ type: 'DRAW_CARD', payload: { playerId: targets[0]! } } as GameAction] : []),
                    ],
                },
            },
            choices: {
                aim: {
                    name: 'Loran: destroy which artifact or enchantment? (or decline — "up to one")',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                        const types = currentTypes(state, loc.entity as MtgCardInstance);
                        return types.includes('artifact') || types.includes('enchantment')
                            ? true : `'${t}' is not an artifact or enchantment.`;
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return declineTriggerTargets(state, abilityTemplateId('loran_of_the_third_path', 'dismantle')); // declined
                        return stampTriggerTargets(state, abilityTemplateId('loran_of_the_third_path', 'dismantle'), [t]);
                    },
                },
            },
        } satisfies MtgCardDef;
