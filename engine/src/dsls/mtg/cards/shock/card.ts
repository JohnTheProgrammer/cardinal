import { MtgCardDef } from '../../types.js';
import { damageAnyTarget, targetCreatureOrPlayer } from '../../utils.js';

export const shock = {
            id: 'shock', name: 'Shock', types: ['instant'], manaCost: 'R',
            text: 'Shock deals 2 damage to any target.',
            validateTargets: targetCreatureOrPlayer,
            resolveEffect: damageAnyTarget(2),
        } satisfies MtgCardDef;
