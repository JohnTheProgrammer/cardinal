/** Bespoke hooks for oliphaunt — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, registerModifier, stampTriggerTargets } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                trumpet: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // "another target creature you control" — needs a legal target.
                        const any = (state.fields.battlefield[controller] || []).some(c => c.id !== self.id && isCreatureNow(state, c));
                        if (!any) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('oliphaunt', 'charge'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('oliphaunt', 'aim'), controller, { oliphaunt: self.id }, index),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                charge: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t || findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)?.fieldName !== 'battlefield') return [];
                        return registerModifier(state, { key: 'trumpet_pump', sourceTemplateId: 'oliphaunt', sourceInstanceId: instance.id, targetId: t });
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    targeted: true,
                    name: 'Oliphaunt: +2/+0 and trample to which OTHER creature you control?',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <another creature you control> }.';
                        if (t === choice.counters?.oliphaunt) return 'Choose ANOTHER creature.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        return perm && isCreatureNow(state, perm) ? true : `'${t}' is not another creature you control.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('oliphaunt', 'charge'), [(answer as { target: string }).target]),
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                trumpet_pump: { calculatePower: (b: number) => b + 2, grantKeywords: ['trample'], untilEndOfTurn: true },
            };
