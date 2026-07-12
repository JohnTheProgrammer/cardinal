/** Bespoke hooks for arena_of_glory — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { currentSubtypes } from '../../utils.js';

export const entersTappedIf: NonNullable<MtgCardDef['entersTappedIf']> = (state, controllerId) =>
                !(state.fields.battlefield[controllerId] || []).some(c =>
                    currentSubtypes(state, c).includes('Mountain'));
