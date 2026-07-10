import { MtgCardDef } from '../../types.js';
import { damageAnyTarget, targetCreatureOrPlayer } from '../../utils.js';

export const lightning_strike = {
            id: 'lightning_strike', name: 'Lightning Strike', types: ['instant'], manaCost: '1R',
            text: 'Lightning Strike deals 3 damage to any target.',
            validateTargets: targetCreatureOrPlayer,
            resolveEffect: damageAnyTarget(3),
        } satisfies MtgCardDef;
