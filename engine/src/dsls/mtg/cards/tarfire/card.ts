import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';

export const tarfire = {
            id: 'tarfire', name: 'Tarfire', types: ['kindred', 'instant'], manaCost: 'R',
            text: 'Tarfire deals 2 damage to any target.',
            subtypes: ['Goblin'],
            validateTargets: targetCreatureOrPlayer,
            resolveEffect: (_s, instance, _c, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 2, sourceId: instance.id } },
            ],
        } satisfies MtgCardDef;
