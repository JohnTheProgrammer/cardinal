import { MtgCardDef } from '../../types.js';
import { exileDoomTrigger, shallowGraveActions } from '../shared/builders.js';

export const shallow_grave = {
            id: 'shallow_grave', name: 'Shallow Grave', types: ['instant'], manaCost: '1B',
            text: 'Return the top creature card of your graveyard to the battlefield. That creature gains haste until end of turn. Exile it at the beginning of the next end step.',
            resolveEffect: (state, instance, controllerId, _targets) =>
                shallowGraveActions(state, 'shallow_grave', controllerId),
            triggers: { exile_doom: exileDoomTrigger() },
            modifiers: { rush_haste: { grantKeywords: ['haste'], untilEndOfTurn: true } },
        } satisfies MtgCardDef;
