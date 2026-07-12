/** Bespoke hooks for shallow_grave — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { exileDoomTrigger, shallowGraveActions } from '../shared/builders.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
                shallowGraveActions(state, 'shallow_grave', controllerId);

export const triggers: NonNullable<MtgCardDef['triggers']> = { exile_doom: exileDoomTrigger() };
