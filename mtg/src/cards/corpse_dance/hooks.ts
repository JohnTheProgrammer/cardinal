/** Bespoke hooks for corpse_dance — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { chosenOptions } from '../../utils.js';
import { moveEntity } from '../../writes.js';
import { exileDoomTrigger, shallowGraveActions } from '../shared/builders.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
                shallowGraveActions(state, 'corpse_dance', controllerId);

            // Buyback: bought-back copies return to hand instead of the yard.
export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (_state, instance, controllerId, _targets) => [
                moveEntity({ entityId: instance.id, toField: chosenOptions(instance).includes('buyback') ? 'hand' : 'graveyard', toPlayerId: (instance.owner as string | undefined) ?? controllerId }),
            ];

export const triggers: NonNullable<MtgCardDef['triggers']> = { exile_doom: exileDoomTrigger() };
