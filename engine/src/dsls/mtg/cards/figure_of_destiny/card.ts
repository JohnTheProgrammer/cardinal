import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

/**
         * Figure of Destiny — {R/W} 1/1 Kithkin. Staged self-upgrade, the Figure
         * of Fable pattern: a `stage` counter drives ONE always-on 7b modifier
         * (base P/T + accumulating subtypes by stage); each activated ability is
         * activationCondition-gated on the current stage and re-checks it at
         * resolution ("if this creature is a Spirit/Warrior"). The Avatar stage
         * registers a flying+first-strike grant.
         */
export const figure_of_destiny = {
            id: 'figure_of_destiny', name: 'Figure of Destiny', types: ['creature'], manaCost: '(RW)',
            text: '{R/W}: This creature becomes a Kithkin Spirit with base power and toughness 2/2.\n{R/W}{R/W}{R/W}: If this creature is a Spirit, it becomes a Kithkin Spirit Warrior with base power and toughness 4/4.\n{R/W}{R/W}{R/W}{R/W}{R/W}{R/W}: If this creature is a Warrior, it becomes a Kithkin Spirit Warrior Avatar with base power and toughness 8/8, flying, and first strike.',
            subtypes: ['Kithkin'], colors: ['R', 'W'], power: 1, toughness: 1,
            staticAbilities: ['figure_stage'],
            modifiers: {
                figure_stage: {
                    layer: '7b',
                    calculatePower: (b: number, _state, target) => {
                        const st = (target.counters?.stage as number | undefined) ?? 1;
                        return st >= 4 ? 8 : st === 3 ? 4 : st === 2 ? 2 : b;
                    },
                    calculateToughness: (b: number, _state, target) => {
                        const st = (target.counters?.stage as number | undefined) ?? 1;
                        return st >= 4 ? 8 : st === 3 ? 4 : st === 2 ? 2 : b;
                    },
                    modifySubtypes: (subtypes: string[], _state, target) => {
                        const st = ((target as MtgCardInstance).counters?.stage as number | undefined) ?? 1;
                        if (st >= 4) return ['Kithkin', 'Spirit', 'Warrior', 'Avatar'];
                        if (st === 3) return ['Kithkin', 'Spirit', 'Warrior'];
                        if (st === 2) return ['Kithkin', 'Spirit'];
                        return subtypes;
                    },
                },
                avatar_wings: { grantKeywords: ['flying', 'firstStrike'] },
            },
            abilities: {
                spirit: {
                    name: 'Figure of Destiny: become a 2/2 Kithkin Spirit', manaCost: '(RW)',
                    activationCondition: (_state, source) =>
                        (((source.counters?.stage as number | undefined) ?? 1) === 1) ? true : 'Figure of Destiny has already grown past this stage.',
                    resolveEffect: (state, instance) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield' || (((loc.entity as MtgCardInstance).counters?.stage as number | undefined) ?? 1) !== 1) return [];
                        return [modifyEntityCounter({ entityId: source, counterKey: 'stage', operation: 'set', value: 2 })];
                    },
                },
                warrior: {
                    name: 'Figure of Destiny: if a Spirit, become a 4/4 Kithkin Spirit Warrior', manaCost: '(RW)(RW)(RW)',
                    activationCondition: (_state, source) =>
                        (((source.counters?.stage as number | undefined) ?? 1) === 2) ? true : 'Figure of Destiny must be a Spirit for this stage.',
                    resolveEffect: (state, instance) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield' || (((loc.entity as MtgCardInstance).counters?.stage as number | undefined) ?? 1) !== 2) return [];
                        return [modifyEntityCounter({ entityId: source, counterKey: 'stage', operation: 'set', value: 3 })];
                    },
                },
                avatar: {
                    name: 'Figure of Destiny: if a Warrior, become an 8/8 Kithkin Spirit Warrior Avatar with flying and first strike', manaCost: '(RW)(RW)(RW)(RW)(RW)(RW)',
                    activationCondition: (_state, source) =>
                        (((source.counters?.stage as number | undefined) ?? 1) === 3) ? true : 'Figure of Destiny must be a Warrior for this stage.',
                    resolveEffect: (state, instance) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield' || (((loc.entity as MtgCardInstance).counters?.stage as number | undefined) ?? 1) !== 3) return [];
                        return [
                            modifyEntityCounter({ entityId: source, counterKey: 'stage', operation: 'set', value: 4 }),
                            ...registerModifier(state, { key: 'avatar_wings', sourceTemplateId: 'figure_of_destiny', sourceInstanceId: source, targetId: source }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
