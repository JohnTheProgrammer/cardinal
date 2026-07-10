import { MtgCardDef } from '../../types.js';
import { scryActions, scryChoiceDef } from '../../utils.js';

export const preordain = {
            id: 'preordain', name: 'Preordain', types: ['sorcery'], manaCost: 'U',
            text: 'Scry 2, then draw a card.',
            resolveEffect: (state, instance, controllerId, _targets) =>
                scryActions(state, 'preordain', controllerId, 2, instance.id),
            choices: { scry: scryChoiceDef(2, { thenDraw: 1, cardId: 'preordain' }) },
        } satisfies MtgCardDef;
