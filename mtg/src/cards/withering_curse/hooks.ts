/** Bespoke hooks for withering_curse (data half in card.json): mass -2/-2,
 *  upgraded to a full wrath when the life_gained_this_turn tally is live
 *  (the facts tier — and the tally the state lint just taught to sweep). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { destroyPermanent, isCreatureNow, registerModifier } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
    const infused = (state.counters.life_gained_this_turn[controllerId] ?? 0) > 0;
    const actions: GameAction[] = [];
    for (const pid of state.players) {
        for (const perm of state.fields.battlefield[pid] || []) {
            if (!isCreatureNow(state, perm)) continue;
            if (infused) actions.push(...destroyPermanent(state, perm.id));
            else actions.push(...registerModifier(state, { key: 'curse', sourceTemplateId: 'withering_curse', sourceInstanceId: instance.id, targetId: perm.id }));
        }
    }
    return actions;
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    curse: { untilEndOfTurn: true, calculatePower: (b) => b - 2, calculateToughness: (b) => b - 2 },
};
