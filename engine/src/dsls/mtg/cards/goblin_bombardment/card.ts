import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';

export const goblin_bombardment = {
            id: 'goblin_bombardment', name: 'Goblin Bombardment', types: ['enchantment'], manaCost: '1R',
            text: 'Sacrifice a creature: This enchantment deals 1 damage to any target.',
            abilities: {
                bombard: {
                    name: 'Goblin Bombardment: sacrifice a creature, 1 damage to any target',
                    costComponents: { sacrifice: { type: 'creature', count: 1 } },
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (_s, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 1, sourceId: instance.counters!.source as string } },
                    ],
                },
            },
        } satisfies MtgCardDef;
