/** Bespoke hooks for scythecat_cub — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                landfall: landfallTrigger((state, self, controller, _landId, index) => {
                    if (!(state.fields.battlefield[controller] || []).some(c => isCreatureNow(state, c))) return [];
                    return [
                        ...mintAbilityOnStack(state, abilityTemplateId('scythecat_cub', 'grow'), self.id, controller, [], index, { targetsPending: true }),
                        ...postChoice(state, choiceTemplateId('scythecat_cub', 'aim'), controller, {}, index),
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
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const src = instance.counters?.source as string;
                        const cat = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src)?.entity as MtgCardInstance | undefined;
                        const turn = state.turnState.turnNumber;
                        const n = ((cat?.counters?.landfall_turn as number | undefined) === turn
                            ? ((cat?.counters?.landfall_n as number | undefined) ?? 0) : 0) + 1;
                        const target = loc.entity as MtgCardInstance;
                        const grant = n === 2
                            ? ((target.counters?.plus1 as number | undefined) ?? 0) // double instead
                            : 1;
                        return [
                            ...(cat ? [
                                modifyEntityCounter({ entityId: src, counterKey: 'landfall_turn', operation: 'set', value: turn }),
                                modifyEntityCounter({ entityId: src, counterKey: 'landfall_n', operation: 'set', value: n }),
                            ] : []),
                            ...(grant > 0 ? [modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: grant })] : []),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    targeted: true,
                    name: 'Scythecat Cub: +1/+1 counter on which creature you control?',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature you control> }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        return perm && isCreatureNow(state, perm) ? true : `'${t}' is not a creature you control.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('scythecat_cub', 'grow'), [(answer as { target: string }).target]),
                },
            };
