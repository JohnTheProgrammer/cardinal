/** Bespoke hooks for lightshield_array (Invasion of Gobakhan's back face):
 *  end-step counters for every creature carrying the attackedThisTurn stamp
 *  (the tracksAttackers-gated provenance DECLARE_ATTACKERS writes), and a
 *  sacrifice ability granting the team hexproof+indestructible until EOT. */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    honors: {
        on: 'END_STEP_BEGAN',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller || action.payload?.playerId !== controller) return [];
            const actions: GameAction[] = [];
            for (const pid of state.players) {
                for (const perm of state.fields.battlefield[pid] || []) {
                    if (perm.counters?.attackedThisTurn === true && isCreatureNow(state, perm)) {
                        actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'plus1', operation: 'add', value: 1 }));
                    }
                }
            }
            return actions;
        },
    },
};

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    bulwark: {
        name: 'Lightshield Array: sacrifice — your creatures gain hexproof and indestructible until end of turn',
        sacrificeSourceCost: true,
        resolveEffect: (state, instance, controllerId, _targets) => {
            const actions: GameAction[] = [];
            for (const perm of state.fields.battlefield[controllerId] || []) {
                if (!isCreatureNow(state, perm)) continue;
                actions.push(...registerModifier(state, { key: 'arrayed', sourceTemplateId: 'lightshield_array', sourceInstanceId: instance.counters!.source as string, targetId: perm.id }));
            }
            return actions;
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    arrayed: { untilEndOfTurn: true, grantKeywords: ['hexproof', 'indestructible'] },
};
