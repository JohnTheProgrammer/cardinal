/** Bespoke hooks for eiganjo_seat_of_the_empire (data half in card.json) —
 *  the boseiju/sokenzan channel shape (same per-legendary discount), targeted
 *  at an attacking or blocking creature. */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { reduceGeneric } from '../../utils.js';

export const channel: NonNullable<MtgCardDef['channel']> = {
    cost: (state, controllerId) => reduceGeneric('2W',
        (state.fields.battlefield[controllerId] || []).filter(c => {
            const b = getCardBehavior(getMtgDsl(), c);
            return b.types.includes('creature') && (b.supertypes ?? []).includes('Legendary');
        }).length),
    name: 'Eiganjo: 4 damage to an attacking or blocking creature',
    validateTargets: (state, targets, _casterId) => {
        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
        if (!loc || loc.fieldName !== 'battlefield') return 'Requires one target attacking or blocking creature.';
        const inst = loc.entity as MtgCardInstance;
        // Truthiness matches the combat chokepoint's own reads (utils.ts).
        const inCombat = Boolean(inst.counters?.attacking || inst.counters?.blocking);
        return inCombat ? true : `'${inst.name}' is not attacking or blocking.`;
    },
    resolveEffect: (state, instance, _controllerId, targets) =>
        targets[0] ? [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0], amount: 4, sourceId: instance.id } }] : [],
};
