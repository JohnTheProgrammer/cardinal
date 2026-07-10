import { MtgCardDef } from '../../types.js';
import { chosenOptions } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { exileDoomTrigger, shallowGraveActions } from '../shared/builders.js';

export const corpse_dance = {
            id: 'corpse_dance', name: 'Corpse Dance', types: ['instant'], manaCost: '2B',
            text: 'Buyback {2}. Return the top creature card of your graveyard to the battlefield. That creature gains haste until end of turn. Exile it at the beginning of the next end step.',
            optionalCosts: { max: 1, options: { buyback: { cost: '2', name: 'Buyback {2}' } } },
            resolveEffect: (state, instance, controllerId, _targets) =>
                shallowGraveActions(state, 'corpse_dance', controllerId),
            // Buyback: bought-back copies return to hand instead of the yard.
            resolveSpell: (_state, instance, controllerId, _targets) => [
                moveEntity({ entityId: instance.id, toField: chosenOptions(instance).includes('buyback') ? 'hand' : 'graveyard', toPlayerId: (instance.owner as string | undefined) ?? controllerId }),
            ],
            triggers: { exile_doom: exileDoomTrigger() },
            modifiers: { rush_haste: { grantKeywords: ['haste'], untilEndOfTurn: true } },
        } satisfies MtgCardDef;
