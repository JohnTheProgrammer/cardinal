import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlaneswalker } from '../../utils.js';
import { pathExileEffect } from '../shared/builders.js';

export const erode = {
            id: 'erode', name: 'Erode', types: ['instant'], manaCost: 'W',
            text: 'Destroy target creature or planeswalker. Its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.',
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (state, instance, _c, targets) => pathExileEffect(state, instance, targets[0]!, 'destroy'),
        } satisfies MtgCardDef;
