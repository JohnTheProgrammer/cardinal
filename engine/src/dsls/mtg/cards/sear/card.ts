import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlaneswalker } from '../../utils.js';

export const sear = {
            id: 'sear', name: 'Sear', types: ['instant'], manaCost: '1R',
            text: 'Sear deals 4 damage to target creature or planeswalker.',
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (_s, instance, _c, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 4, sourceId: instance.id } },
            ],
        } satisfies MtgCardDef;
