/** Bespoke hooks for irohs_demonstration (data half in card.json) — the
 *  abrade modal shape; one sweep mode, one aimed mode. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptionTargets, chosenOptions, isCreatureNow } from '../../utils.js';

export const validateOptions: NonNullable<MtgCardDef['validateOptions']> = (state, _card, _casterId, options, optionTargets) => {
    if (options.includes('focus')) {
        const t = optionTargets['focus']?.[0];
        const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
        if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
            return 'Focus mode: target must be a creature on the battlefield.';
        }
    }
    return true;
};

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
    for (const t of targets) {
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
    }
    return true;
};

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
    const opts = chosenOptions(instance);
    const actions: GameAction[] = [];
    if (opts.includes('spray')) {
        for (const pid of state.players) {
            if (pid === controllerId) continue;
            for (const perm of state.fields.battlefield[pid] || []) {
                if (isCreatureNow(state, perm)) {
                    actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: perm.id, amount: 1, sourceId: instance.counters?.source ?? instance.id } });
                }
            }
        }
    }
    if (opts.includes('focus')) {
        const t = chosenOptionTargets(instance)['focus']?.[0];
        if (t) actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 4, sourceId: instance.counters?.source ?? instance.id } });
    }
    return actions;
};
