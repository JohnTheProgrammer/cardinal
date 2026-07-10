import { MtgCardDef } from '../../types.js';
import { registerModifier, targetCreature } from '../../utils.js';

export const dismember = {
            id: 'dismember', name: 'Dismember', types: ['instant'], manaCost: '1bb',
            text: '({B/P} can be paid with either {B} or 2 life.) Target creature gets -5/-5 until end of turn.',
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (state, instance, _c, targets) =>
                registerModifier(state, { key: 'shrink', sourceTemplateId: 'dismember', sourceInstanceId: instance.id, targetId: targets[0]! }),
            modifiers: {
                shrink: {
                    calculatePower: (base) => base - 5,
                    calculateToughness: (base) => base - 5,
                    untilEndOfTurn: true,
                },
            },
        } satisfies MtgCardDef;
