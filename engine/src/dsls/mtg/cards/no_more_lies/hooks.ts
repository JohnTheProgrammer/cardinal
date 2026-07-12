/** Bespoke hooks for no_more_lies — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { postPayOrCounter } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) =>
                postPayOrCounter(state, state.fields.stack.find(c => c.id === targets[0])!, 3, 'exile');
