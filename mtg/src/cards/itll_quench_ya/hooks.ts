/** Bespoke hooks for itll_quench_ya (data half in card.json) — the
 *  lose_focus pay-or-counter shape. */
import { MtgCardDef } from '../../types.js';
import { postPayOrCounter } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => {
    const spell = state.fields.stack.find(c => c.id === targets[0]);
    return spell ? postPayOrCounter(state, spell, 2) : [];
};
