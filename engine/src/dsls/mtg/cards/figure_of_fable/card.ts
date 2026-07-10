import { addEffect, findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

/** Figure of Fable — staged self-upgrades: a `stage` counter drives
         *  ONE always-on 7b modifier (stats + subtypes by stage); the Avatar
         *  stage registers hexproof+cantBeBlocked grants and the
         *  protection_from_players damage-prevention row. */
export const figure_of_fable = {
            id: 'figure_of_fable', name: 'Figure of Fable', types: ['creature'], manaCost: '(GW)',
            text: '{G/W}: This creature becomes a Kithkin Scout with base power and toughness 2/3.\n{1}{G/W}{G/W}: If this creature is a Scout, it becomes a Kithkin Soldier with base power and toughness 4/5.\n{3}{G/W}{G/W}{G/W}: If this creature is a Soldier, it becomes a Kithkin Avatar with base power and toughness 7/8 and protection from each of your opponents.',
            subtypes: ['Kithkin'], colors: ['G', 'W'], power: 1, toughness: 1,
            staticAbilities: ['figure_stage'],
            modifiers: {
                figure_stage: {
                    layer: '7b',
                    calculatePower: (b: number, _state, target) => {
                        const st = (target.counters?.stage as number | undefined) ?? 1;
                        return st >= 4 ? 7 : st === 3 ? 4 : st === 2 ? 2 : b;
                    },
                    calculateToughness: (b: number, _state, target) => {
                        const st = (target.counters?.stage as number | undefined) ?? 1;
                        return st >= 4 ? 8 : st === 3 ? 5 : st === 2 ? 3 : b;
                    },
                    modifySubtypes: (subtypes: string[], _state, target) => {
                        const st = ((target as MtgCardInstance).counters?.stage as number | undefined) ?? 1;
                        if (st >= 4) return ['Kithkin', 'Avatar'];
                        if (st === 3) return ['Kithkin', 'Soldier'];
                        if (st === 2) return ['Kithkin', 'Scout'];
                        return subtypes;
                    },
                },
                avatar_shield: { grantKeywords: ['hexproof', 'cantBeBlocked'] },
            },
            abilities: {
                scout: {
                    name: 'Figure of Fable: become a 2/3 Kithkin Scout', manaCost: '(GW)',
                    activationCondition: (state, source) => {
                        void state;
                        return (((source.counters?.stage as number | undefined) ?? 1) === 1)
                            ? true : 'Figure of Fable has already grown past this stage.';
                    },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        if ((((loc.entity as MtgCardInstance).counters?.stage as number | undefined) ?? 1) !== 1) return [];
                        return [modifyEntityCounter({ entityId: source, counterKey: 'stage', operation: 'set', value: 2 })];
                    },
                },
                soldier: {
                    name: 'Figure of Fable: if a Scout, become a 4/5 Kithkin Soldier', manaCost: '1(GW)(GW)',
                    activationCondition: (state, source) => {
                        void state;
                        return (((source.counters?.stage as number | undefined) ?? 1) === 2)
                            ? true : 'Figure of Fable must be a Scout for this stage.';
                    },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        // "If this creature is a Scout" — re-checked at resolution.
                        if ((((loc.entity as MtgCardInstance).counters?.stage as number | undefined) ?? 1) !== 2) return [];
                        return [modifyEntityCounter({ entityId: source, counterKey: 'stage', operation: 'set', value: 3 })];
                    },
                },
                avatar: {
                    name: 'Figure of Fable: if a Soldier, become a 7/8 Kithkin Avatar with protection from your opponents', manaCost: '3(GW)(GW)(GW)',
                    activationCondition: (state, source) => {
                        void state;
                        return (((source.counters?.stage as number | undefined) ?? 1) === 3)
                            ? true : 'Figure of Fable must be a Soldier for this stage.';
                    },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        if ((((loc.entity as MtgCardInstance).counters?.stage as number | undefined) ?? 1) !== 3) return [];
                        return [
                            modifyEntityCounter({ entityId: source, counterKey: 'stage', operation: 'set', value: 4 }),
                            ...registerModifier(state, { key: 'avatar_shield', sourceTemplateId: 'figure_of_fable', sourceInstanceId: source, targetId: source }),
                            addEffect({ effect: {
                                instanceId: `protection_players_${source}`,
                                sourceInstanceId: source, sourceTemplateId: 'figure_of_fable',
                                kind: 'permission', key: 'protection_from_players', order: 0,
                                targetId: source,
                            } }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
