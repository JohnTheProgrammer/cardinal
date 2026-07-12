/** Bespoke hooks for detectives_phoenix — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, enterBattlefield, isCreatureNow } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, _casterId, self) => {
                if (self?.method !== 'bestow') {
                    return targets.length === 0 ? true : "Cast normally, Detective's Phoenix targets nothing (bestow it to enchant a creature).";
                }
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                    return 'Bestow: target one creature on the battlefield.';
                }
                return true;
            };

export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, targets) => {
                const bestowed = chosenMethod(instance) === 'bestow';
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    modifyEntityCounter({ entityId: instance.id, counterKey: 'attachedTo', operation: 'set', value: bestowed ? targets[0]! : '' }),
                    ...(bestowed ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number })] : []),
                ];
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                bestow_strip: {
                    modifyTypes: (types: string[], _state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance) =>
                        target.counters?.attachedTo ? types.filter(t => t !== 'creature') : types,
                },
                bestow_boost: {
                    aura: true,
                    matchTarget: (state, source, target) =>
                        (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id,
                    calculatePower: (base: number) => base + 2,
                    calculateToughness: (base: number) => base + 2,
                    grantKeywords: ['flying', 'haste'],
                },
            };
