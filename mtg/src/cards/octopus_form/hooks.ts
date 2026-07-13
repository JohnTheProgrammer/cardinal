/** Bespoke hooks for octopus_form (data half in card.json) — dismember-shape
 *  until-EOT modifier (+1/+1, hexproof) plus the untap. */
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { registerModifier } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
    if (!targets[0]) return [];
    return [
        ...registerModifier(state, { key: 'inked', sourceTemplateId: 'octopus_form', sourceInstanceId: instance.id, targetId: targets[0] }),
        modifyEntityCounter({ entityId: targets[0], counterKey: 'tapped', operation: 'set', value: false }),
    ];
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    inked: {
        untilEndOfTurn: true,
        calculatePower: (b) => b + 1,
        calculateToughness: (b) => b + 1,
        grantKeywords: ['hexproof'],
    },
};
