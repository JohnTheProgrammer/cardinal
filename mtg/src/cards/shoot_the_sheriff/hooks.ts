/** Bespoke hooks for shoot_the_sheriff (data half in card.json). Outlaw =
 *  the five CR 205.3m batch subtypes, checked over EFFECTIVE subtypes. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes, destroyPermanent, isCreatureNow } from '../../utils.js';

const OUTLAWS = ['Assassin', 'Mercenary', 'Pirate', 'Rogue', 'Warlock'];

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
    const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
    if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
        return 'Requires one target non-outlaw creature.';
    }
    const subs = currentSubtypes(state, loc.entity as MtgCardInstance);
    return OUTLAWS.some(o => subs.includes(o))
        ? `'${(loc.entity as MtgCardInstance).name}' is an outlaw.` : true;
};

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) =>
    targets[0] ? destroyPermanent(state, targets[0]) : [];
