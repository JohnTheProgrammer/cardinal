/** Bespoke hooks for figure_of_destiny — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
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
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
