/** Bespoke hooks for bristly_bill — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                landfall: landfallTrigger((state, self, controller, _landId, index) => {
                    const anyCreature = state.players.some(p => (state.fields.battlefield[p] || []).some(c => isCreatureNow(state, c)));
                    if (!anyCreature) return [];
                    return [
                        ...mintAbilityOnStack(state, abilityTemplateId('bristly_bill', 'grow'), self.id, controller, [], index, { targetsPending: true }),
                        ...postChoice(state, choiceTemplateId('bristly_bill', 'aim'), controller, {}, index),
                    ];
                }),
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                grow: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 })] : [];
                    },
                },
                cultivate: {
                    name: 'Bristly Bill: double +1/+1 counters on each creature you control', manaCost: '3GG',
                    resolveEffect: (state, instance, controllerId) => {
                        return (state.fields.battlefield[controllerId] || [])
                            .filter(c => isCreatureNow(state, c))
                            .map(c => modifyEntityCounter({ entityId: c.id, counterKey: 'plus1', operation: 'add', value: (c.counters?.plus1 as number | undefined) ?? 0 }));
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    targeted: true,
                    name: 'Bristly Bill: +1/+1 counter on which creature?',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature on the battlefield.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('bristly_bill', 'grow'), [(answer as { target: string }).target]),
                },
            };
