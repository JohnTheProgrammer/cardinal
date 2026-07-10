import { MtgCardDef } from '../../types.js';
import { damageAnyTarget, targetCreatureOrPlayer } from '../../utils.js';

export const fireblast = {
            id: 'fireblast', name: 'Fireblast', types: ['instant'], manaCost: '4RR',
            text: "You may sacrifice two Mountains rather than pay this spell's mana cost. Fireblast deals 4 damage to any target.",
            alternateCosts: {
                pitch: { name: 'Sacrifice two Mountains', cost: { sacrifice: { subtype: 'Mountain', count: 2 } } },
            },
            validateTargets: targetCreatureOrPlayer,
            resolveEffect: damageAnyTarget(4),
        } satisfies MtgCardDef;
