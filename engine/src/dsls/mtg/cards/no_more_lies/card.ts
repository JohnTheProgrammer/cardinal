import { MtgCardDef } from '../../types.js';
import { postPayOrCounter, targetStackSpell } from '../../utils.js';

/** No More Lies — counter unless pays {3} (the pay-or-counter suite),
         *  countered-this-way exiles instead of graveyard (the new
         *  postPayOrCounter toZone pass-through to the shared pay_or_counter
         *  choice). */
export const no_more_lies = {
            id: 'no_more_lies', name: 'No More Lies', types: ['instant'], manaCost: 'WU',
            text: "Counter target spell unless its controller pays {3}. If that spell is countered this way, exile it instead of putting it into its owner's graveyard.",
            colors: ['W', 'U'],
            validateTargets: targetStackSpell(),
            resolveEffect: (state, _i, _c, targets) =>
                postPayOrCounter(state, state.fields.stack.find(c => c.id === targets[0])!, 3, 'exile'),
        } satisfies MtgCardDef;
