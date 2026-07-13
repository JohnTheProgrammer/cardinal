/** Bespoke hooks for ray_of_enfeeblement (data half in card.json) — the
 *  dismember shape, with the modifier key picked by the victim's color at
 *  resolution. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { instanceColors, registerModifier } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
    const loc = targets[0] ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]) : null;
    if (!loc || loc.fieldName !== 'battlefield') return [];
    const white = instanceColors(loc.entity as MtgCardInstance).includes('W');
    return registerModifier(state, { key: white ? 'wither_white' : 'wither', sourceTemplateId: 'ray_of_enfeeblement', sourceInstanceId: instance.id, targetId: targets[0]! });
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    wither: { untilEndOfTurn: true, calculatePower: (b) => b - 4, calculateToughness: (b) => b - 1 },
    wither_white: { untilEndOfTurn: true, calculatePower: (b) => b - 4, calculateToughness: (b) => b - 4 },
};
