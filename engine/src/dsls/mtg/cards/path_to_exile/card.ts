import { MtgCardDef } from '../../types.js';
import { targetCreature } from '../../utils.js';
import { pathExileEffect } from '../shared/builders.js';

export const path_to_exile = {
            id: 'path_to_exile', name: 'Path to Exile', types: ['instant'], manaCost: 'W',
            text: 'Exile target creature. Its controller may search their library for a basic land card, put that card onto the battlefield tapped, then shuffle.',
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (state, instance, _c, targets) => pathExileEffect(state, instance, targets[0]!, 'exile'),
        } satisfies MtgCardDef;
