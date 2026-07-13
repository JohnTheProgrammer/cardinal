/** Bespoke hooks for abrupt_decay (data half in card.json — uncounterable is
 *  the printed-static def flag, Hexing Squelcher's slot). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent, manaValue } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
    const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
    if (!loc || loc.fieldName !== 'battlefield') return 'Requires one target nonland permanent with mana value 3 or less.';
    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
    if (b.types.includes('land')) return `'${(loc.entity as MtgCardInstance).name}' is a land.`;
    return manaValue(b) <= 3 ? true : `'${(loc.entity as MtgCardInstance).name}' has mana value greater than 3.`;
};

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) =>
    targets[0] ? destroyPermanent(state, targets[0]) : [];
