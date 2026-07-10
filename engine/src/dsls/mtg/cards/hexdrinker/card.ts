import { addEffect, findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

/**
         * Hexdrinker — {G} 2/1 Snake. Level up {1} (sorcery-speed activated
         * ability adding a `level` counter). A `level`-driven 7b modifier sets
         * P/T by band (0-2: 2/1, 3-7: 4/4, 8+: 6/6). Crossing level 3 registers a
         * `protection_from_type` instant row (NEW: honored by the CAST_SPELL
         * targeting check via the spell's types); crossing level 8 registers a
         * `protection_everything` row (The One Ring's — targeting + damage
         * prevention), which supersedes the instant row (kept, redundant).
         */
export const hexdrinker = {
            id: 'hexdrinker', name: 'Hexdrinker', types: ['creature'], manaCost: 'G',
            text: 'Level up {1} ({1}: Put a level counter on this. Level up only as a sorcery.)\nLEVEL 3-7: 4/4, protection from instants.\nLEVEL 8+: 6/6, protection from everything.',
            colors: ['G'], subtypes: ['Snake'], power: 2, toughness: 1,
            staticAbilities: ['hex_pt'],
            modifiers: {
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
            },
            abilities: {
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
            },
        } satisfies MtgCardDef;
