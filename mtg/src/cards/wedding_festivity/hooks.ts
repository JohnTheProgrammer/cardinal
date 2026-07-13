/** Bespoke hooks for wedding_festivity (Wedding Announcement's back face) —
 *  the magda anthem shape over ALL your creatures. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    revelry: {
        aura: true, layer: '7c',
        calculatePower: (base) => base + 1,
        calculateToughness: (base) => base + 1,
        matchTarget: (state, source, target) => {
            const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
            return !!ctrl && !!loc && loc.fieldName === 'battlefield' && loc.playerId === ctrl
                && isCreatureNow(state, loc.entity as MtgCardInstance);
        },
    },
};
