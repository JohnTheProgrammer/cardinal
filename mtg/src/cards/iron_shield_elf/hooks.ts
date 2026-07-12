/** Bespoke hooks for iron_shield_elf — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
