/** Bespoke hooks for sokenzan_crucible_of_defiance (data half in card.json) —
 *  the boseiju channel shape with the same per-legendary-creature discount.
 *  "They gain haste until end of turn" is modeled as entering WITHOUT
 *  summoning sickness (haste's only observable for a mid-turn token; next
 *  turn the sickness would have worn off anyway). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { mintCreatureTokens, reduceGeneric } from '../../utils.js';

export const channel: NonNullable<MtgCardDef['channel']> = {
    cost: (state, controllerId) => reduceGeneric('3R',
        (state.fields.battlefield[controllerId] || []).filter(c => {
            const b = getCardBehavior(getMtgDsl(), c);
            return b.types.includes('creature') && (b.supertypes ?? []).includes('Legendary');
        }).length),
    name: 'Sokenzan: create two hasty 1/1 Spirits',
    resolveEffect: (state, instance, controllerId, _targets) =>
        mintCreatureTokens(state, 'spirit_wst_token', controllerId, 2, {
            enterCounters: { summoningSickness: false },
            uniq: instance.id,
        }),
};
