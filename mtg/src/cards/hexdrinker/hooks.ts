/** Bespoke hooks for hexdrinker — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                hex_pt: {
                    layer: '7b',
                    calculatePower: (b: number, _state, target) => {
                        const l = (target.counters?.level as number | undefined) ?? 0;
                        return l >= 8 ? 6 : l >= 3 ? 4 : b;
                    },
                    calculateToughness: (b: number, _state, target) => {
                        const l = (target.counters?.level as number | undefined) ?? 0;
                        return l >= 8 ? 6 : l >= 3 ? 4 : b;
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                level_up: {
                    name: 'Hexdrinker: Level up {1}', manaCost: '1', sorceryOnly: true,
                    resolveEffect: (state, instance) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const next = (((loc.entity as MtgCardInstance).counters?.level as number | undefined) ?? 0) + 1;
                        const actions: GameAction[] = [modifyEntityCounter({ entityId: source, counterKey: 'level', operation: 'add', value: 1 })];
                        if (next === 3) {
                            actions.push(addEffect({ effect: {
                                instanceId: `hex_prot_instant_${source}`, sourceInstanceId: source, sourceTemplateId: 'hexdrinker',
                                kind: 'permission', key: 'protection_from_type', order: 0, targetId: source, counters: { cardType: 'instant' },
                            } }));
                        }
                        if (next === 8) {
                            actions.push(addEffect({ effect: {
                                instanceId: `hex_prot_all_${source}`, sourceInstanceId: source, sourceTemplateId: 'hexdrinker',
                                kind: 'permission', key: 'protection_everything', order: 0, targetId: source,
                            } }));
                        }
                        return actions;
                    },
                },
            };
