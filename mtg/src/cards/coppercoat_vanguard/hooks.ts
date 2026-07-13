/** Bespoke hooks for coppercoat_vanguard (data half in card.json) — the
 *  magda_brazen_outlaw anthem shape (aura modifier + matchTarget over
 *  EFFECTIVE subtypes) with a grantWard rider (the Lavaspur slot). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    human_anthem: {
        aura: true, layer: '7c',
        calculatePower: (base) => base + 1,
        grantWard: 1,
        matchTarget: (state, source, target) => {
            if (target.id === source.id) return false;
            const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
            if (!ctrl || !loc || loc.fieldName !== 'battlefield' || loc.playerId !== ctrl) return false;
            return currentSubtypes(state, loc.entity as MtgCardInstance).includes('Human');
        },
    },
};
