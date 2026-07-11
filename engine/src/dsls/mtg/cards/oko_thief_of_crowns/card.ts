import { findEntity, modifyEntityCounter, removeEffect } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, currentTypes, gainControl, isCreatureNow, mintCreatureTokens, registerModifier } from '../../utils.js';

export const oko_thief_of_crowns = {
            id: 'oko_thief_of_crowns', name: 'Oko, Thief of Crowns', types: ['planeswalker'], manaCost: '1GU',
            text: '+2: Create a Food token. +1: Target artifact or creature loses all abilities and becomes a green Elk creature with base power and toughness 3/3. −5: Exchange control of target artifact or creature you control and target creature an opponent controls with power 3 or less.',
            supertypes: ['Legendary'], subtypes: ['Oko'], loyalty: 4,
            abilities: {
                feast: {
                    name: 'Oko +2: create a Food token', loyaltyCost: 2,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        mintCreatureTokens(state, 'food_token', controllerId, 1),
                },
                elk: {
                    name: 'Oko +1: turn an artifact or creature into a 3/3 Elk', loyaltyCost: 1,
                    validateTargets: (state, targets) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield') return 'Requires one target artifact or creature.';
                        const inst = loc.entity as MtgCardInstance;
                        return isCreatureNow(state, inst) || currentTypes(state, inst).includes('artifact')
                            ? true : `'${inst.name}' is not an artifact or creature.`;
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        const t = targets[0]!;
                        if (!findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)) return [];
                        return [
                            // "Loses all abilities": de-register everything it
                            // sourced, gate its printed surface, then the elk
                            // form (type-set + 7b base 3/3).
                            ...(state.effects ?? [])
                                .filter(e => e.sourceInstanceId === t)
                                .map(e => removeEffect({ instanceId: e.instanceId })),
                            modifyEntityCounter({ entityId: t, counterKey: 'abilitiesLost', operation: 'set', value: true }),
                            // The loss's layer-6 timestamp: grants OLDER than
                            // this stop applying; NEWER ones stick (CR 613.7).
                            modifyEntityCounter({ entityId: t, counterKey: 'abilitiesLostSeq', operation: 'set', value: state.counters.entity_seq as number }),
                            ...registerModifier(state, { key: 'elked', sourceTemplateId: 'oko_thief_of_crowns', sourceInstanceId: t, targetId: t }),
                        ];
                    },
                },
                swap: {
                    name: 'Oko −5: exchange an artifact/creature for their small creature', loyaltyCost: -5,
                    targetArity: { min: 2, max: 2 }, // exchange = two targets composed client-side
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 2) return 'Requires two targets: yours, then theirs.';
                        const mine = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!mine || mine.fieldName !== 'battlefield' || mine.playerId !== casterId) return 'First target must be an artifact or creature you control.';
                        const m = mine.entity as MtgCardInstance;
                        if (!isCreatureNow(state, m) && !currentTypes(state, m).includes('artifact')) return `'${m.name}' is not an artifact or creature.`;
                        const theirs = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[1]!);
                        if (!theirs || theirs.fieldName !== 'battlefield' || theirs.playerId === casterId) return 'Second target must be a creature an opponent controls.';
                        const th = theirs.entity as MtgCardInstance;
                        if (!isCreatureNow(state, th)) return `'${th.name}' is not a creature.`;
                        if (calculatePower(state, th) > 3) return `'${th.name}' has power greater than 3.`;
                        return true;
                    },
                    resolveEffect: (state, _instance, controllerId, targets) => {
                        const mine = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        const theirs = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[1]!);
                        if (!mine || !theirs) return [];
                        return [
                            ...gainControl(state, targets[0]!, theirs.playerId!),
                            ...gainControl(state, targets[1]!, controllerId),
                        ];
                    },
                },
            },
            modifiers: {
                elked: {
                    layer: '7b',
                    modifyTypes: () => ['creature'],
                    modifySubtypes: () => ['Elk'],
                    calculatePower: () => 3,
                    calculateToughness: () => 3,
                },
            },
        } satisfies MtgCardDef;
