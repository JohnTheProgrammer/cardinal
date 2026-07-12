/** Bespoke hooks for flowstone_infusion (data half in card.json).
 *  Why hooks: the until-EOT stat modifier pair (the dismember reference
 *  shape) — promotion candidate once a pump-spell factory exists. */
import { MtgCardDef } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) =>
    registerModifier(state, { key: 'infuse', sourceTemplateId: 'flowstone_infusion', sourceInstanceId: instance.id, targetId: targets[0]! });

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    infuse: {
        calculatePower: (base) => base + 2,
        calculateToughness: (base) => base - 2,
        untilEndOfTurn: true,
    },
};
