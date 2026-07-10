import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { gainLife, isCreatureNow, mintCreatureTokens, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const the_wandering_emperor = {
            id: 'the_wandering_emperor', name: 'The Wandering Emperor', types: ['planeswalker'], manaCost: '2WW',
            text: 'Flash. While she entered this turn, activate loyalty at instant speed. +1: +1/+1 counter on up to one creature; it gains first strike. −1: 2/2 Samurai with vigilance. −2: Exile target tapped creature; gain 2 life.',
            supertypes: ['Legendary'], loyalty: 3,
            validateCast: () => true, // Flash
            loyaltyAtInstantSpeed: true,
            abilities: {
                bolster: {
                    name: 'Emperor +1: counter + first strike', loyaltyCost: 1,
                    validateTargets: (state, targets) => {
                        if (targets.length === 0) return true;
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : 'Up to one target creature.';
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        if (!targets[0] || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0])) return [];
                        return [
                            modifyEntityCounter({ entityId: targets[0], counterKey: 'plus1', operation: 'add', value: 1 }),
                            ...registerModifier(state, { key: 'imperial_edge', sourceTemplateId: 'the_wandering_emperor', sourceInstanceId: targets[0], targetId: targets[0] }),
                        ];
                    },
                },
                muster: {
                    name: 'Emperor −1: a 2/2 Samurai', loyaltyCost: -1,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        mintCreatureTokens(state, 'samurai_token', controllerId, 1),
                },
                condemn: {
                    name: 'Emperor −2: exile a tapped creature, gain 2', loyaltyCost: -2,
                    validateTargets: (state, targets) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) return 'Target a tapped creature.';
                        return (loc.entity as MtgCardInstance).counters?.tapped === true ? true : `'${(loc.entity as MtgCardInstance).name}' is untapped.`;
                    },
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [
                            moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                            ...gainLife(state, controllerId, 2),
                        ];
                    },
                },
            },
            modifiers: {
                imperial_edge: { grantKeywords: ['firstStrike'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
