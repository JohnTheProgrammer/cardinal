import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer, damageAnyTarget } from '../../utils.js';

export const lightning_bolt = {
    id: 'lightning_bolt', name: 'Lightning Bolt', types: ['instant'], manaCost: 'R',
    text: 'Lightning Bolt deals 3 damage to any target.',
    validateTargets: targetCreatureOrPlayer,
    resolveEffect: damageAnyTarget(3),
} satisfies MtgCardDef;
