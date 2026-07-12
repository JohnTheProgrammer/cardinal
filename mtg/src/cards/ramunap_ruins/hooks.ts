/** Bespoke hooks for ramunap_ruins (data half in card.json).
 *  Why hooks: the burn ability — cost machinery covers the sacrifice-a-Desert
 *  component (payload.payment.sacrifice), the effect is 2 to each opponent. */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    burn: {
        name: 'Ramunap Ruins: 2 damage to each opponent',
        manaCost: '2RR', tapCost: true,
        costComponents: { sacrifice: { subtype: 'Desert', count: 1 } },
        resolveEffect: (state, instance, controllerId, _targets) => {
            const actions: GameAction[] = [];
            for (const pid of state.players) {
                if (pid === controllerId) continue;
                actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: pid, amount: 2, sourceId: instance.counters?.source ?? instance.id } });
            }
            return actions;
        },
    },
};
