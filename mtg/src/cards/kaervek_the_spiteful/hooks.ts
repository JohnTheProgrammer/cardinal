/** Bespoke hooks for kaervek_the_spiteful (data half in card.json) — the
 *  coppercoat anthem shape, negative, matching EVERY other creature (both
 *  players; SBAs collect the X/1s). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    spite: {
        aura: true, layer: '7c',
        calculatePower: (base) => base - 1,
        calculateToughness: (base) => base - 1,
        matchTarget: (state, source, target) => {
            if (target.id === source.id) return false;
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
            return !!loc && loc.fieldName === 'battlefield' && isCreatureNow(state, target);
        },
    },
};
