/** Bespoke hooks for lose_focus — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { postPayOrCounter } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => {
                const spell = state.fields.stack.find(c => c.id === targets[0]);
                return spell ? postPayOrCounter(state, spell, 2) : [];
            };
