/** Bespoke hooks for thalias_lieutenant (data half in card.json): two
 *  PERMANENT_ENTERED triggers — own entry buffs the squad, later Human
 *  entries buff this card. */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes, expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    muster: {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!ctrl) return [];
            const actions: GameAction[] = [];
            for (const perm of state.fields.battlefield[ctrl] || []) {
                if (perm.id === self.id) continue;
                if (isCreatureNow(state, perm) && currentSubtypes(state, perm).includes('Human')) {
                    actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'plus1', operation: 'add', value: 1 }));
                }
            }
            return actions;
        },
    },
    rally: {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            const enteredId = action.payload?.entityId as string | undefined;
            if (!enteredId || enteredId === self.id) return [];
            const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            const entered = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, enteredId);
            if (!ctrl || !entered || entered.fieldName !== 'battlefield' || entered.playerId !== ctrl) return [];
            const inst = entered.entity as MtgCardInstance;
            if (!isCreatureNow(state, inst) || !currentSubtypes(state, inst).includes('Human')) return [];
            return [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })];
        },
    },
};
