/** Bespoke hooks for voyaging_satyr (data half in card.json). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    unwind: {
        name: 'Voyaging Satyr: untap target land', tapCost: true,
        validateTargets: (state, targets) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            return loc && loc.fieldName === 'battlefield'
                && getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('land')
                ? true : 'Requires one target land.';
        },
        resolveEffect: (state, _instance, _c, targets) =>
            targets[0] && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0])?.fieldName === 'battlefield'
                ? [modifyEntityCounter({ entityId: targets[0], counterKey: 'tapped', operation: 'set', value: false })]
                : [],
    },
};
