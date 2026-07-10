import { MtgCardDef } from '../../types.js';
import { targetCreature } from '../../utils.js';

export const flame_slash = {
            id: 'flame_slash', name: 'Flame Slash', types: ['sorcery'], manaCost: 'R',
            text: 'Flame Slash deals 4 damage to target creature.',
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (_s, instance, _c, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 4, sourceId: instance.id } },
            ],
        } satisfies MtgCardDef;
