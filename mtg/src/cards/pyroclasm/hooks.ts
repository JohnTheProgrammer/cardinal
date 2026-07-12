/** Bespoke hooks for pyroclasm (data half in card.json).
 *  Why hooks: sweep damage over every creature — snapshot iteration (the
 *  simultaneity law: siblings compute against one snapshot, apply serially). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance) => {
    const actions: GameAction[] = [];
    for (const pid of state.players) {
        for (const perm of state.fields.battlefield[pid] || []) {
            if (isCreatureNow(state, perm)) {
                actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: perm.id, amount: 2, sourceId: instance.counters?.source ?? instance.id } });
            }
        }
    }
    return actions;
};
