import { MtgCardDef } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

export const sylvan_safekeeper = {
            id: 'sylvan_safekeeper', name: 'Sylvan Safekeeper', types: ['creature'], manaCost: 'G',
            text: 'Sacrifice a land: Target creature you control gains shroud until end of turn.',
            subtypes: ['Human', 'Wizard'], power: 1, toughness: 1,
            abilities: {
                protect: {
                    name: 'Sylvan Safekeeper: target creature you control gains shroud',
                    costComponents: { sacrifice: { type: 'land', count: 1 } },
                    validateTargets: targetCreature('a creature you control', { controller: 'self' }),
                    resolveEffect: (state, instance, _c, targets) =>
                        registerModifier(state, { key: 'safekeep', sourceTemplateId: 'sylvan_safekeeper', sourceInstanceId: instance.id, targetId: targets[0]! }),
                },
            },
            modifiers: {
                safekeep: { grantKeywords: ['shroud'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
