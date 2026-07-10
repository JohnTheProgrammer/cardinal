import { MtgCardDef } from '../../types.js';
import { destroyPermanent, targetCreature } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const infernal_grasp = {
            id: 'infernal_grasp', name: 'Infernal Grasp', types: ['instant'], manaCost: '1B',
            text: 'Destroy target creature. You lose 2 life.',
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (state, _i, controllerId, targets) => [
                ...destroyPermanent(state, targets[0]!),
                modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -2 }),
            ],
        } satisfies MtgCardDef;
