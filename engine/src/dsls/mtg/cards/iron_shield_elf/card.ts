import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const iron_shield_elf = {
            id: 'iron_shield_elf', name: 'Iron-Shield Elf', types: ['creature'], manaCost: '1B',
            text: 'Discard a card: This creature gains indestructible until end of turn. Tap it.',
            subtypes: ['Elf', 'Warrior'], power: 3, toughness: 1,
            abilities: {
                brace: {
                    name: 'Iron-Shield Elf: gain indestructible until end of turn, tap it',
                    costComponents: { discard: { count: 1 } },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName !== 'battlefield') return [];
                        return [
                            ...registerModifier(state, { key: 'brace_shield', sourceTemplateId: 'iron_shield_elf', sourceInstanceId: source, targetId: source }),
                            modifyEntityCounter({ entityId: source, counterKey: 'tapped', operation: 'set', value: true }),
                        ];
                    },
                },
            },
            modifiers: { brace_shield: { grantKeywords: ['indestructible'], untilEndOfTurn: true } },
        } satisfies MtgCardDef;
