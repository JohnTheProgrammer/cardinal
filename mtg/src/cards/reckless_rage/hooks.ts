/** Bespoke hooks for reckless_rage (data half in card.json).
 *  Why hooks: two ROLE-differentiated targets (one theirs, one yours) —
 *  order-independent, roles derived from control at resolution. Relational
 *  targets, so the default all-or-nothing fizzle rule is correct (CR 608.2b). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) => {
    if (targets.length !== 2 || new Set(targets).size !== 2) {
        return 'Requires two different targets: a creature you don\'t control and a creature you control.';
    }
    const locs = targets.map(t => findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t));
    if (locs.some(l => !l || l.fieldName !== 'battlefield' || !isCreatureNow(state, l.entity as MtgCardInstance))) {
        return 'Both targets must be creatures on the battlefield.';
    }
    const controllers = locs.map(l => l!.playerId);
    if (!controllers.includes(casterId) || !controllers.some(c => c !== casterId)) {
        return 'One target must be a creature you control, the other a creature you don\'t.';
    }
    return true;
};

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
    const actions: GameAction[] = [];
    for (const t of targets) {
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
        if (!loc) continue;
        const amount = loc.playerId === controllerId ? 2 : 4;
        actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: t, amount, sourceId: instance.counters?.source ?? instance.id } });
    }
    return actions;
};
