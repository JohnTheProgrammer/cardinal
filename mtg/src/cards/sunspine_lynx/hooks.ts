/** Bespoke hooks for sunspine_lynx (data half in card.json).
 *  DIVERGENCE from print: "Damage can't be prevented" is omitted — the MTG
 *  DSL has no damage-prevention effects for it to switch off, so the static
 *  is inert until prevention machinery exists; card.json text states the
 *  implemented behavior. The no-lifegain static is the preventsLifeGain def
 *  flag (gainLife chokepoint). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    scorch: {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            const actions: GameAction[] = [];
            for (const pid of state.players) {
                const nonbasic = (state.fields.battlefield[pid] || []).filter(c => {
                    const b = getCardBehavior(getMtgDsl(), c);
                    return b.types.includes('land') && !(b.supertypes ?? []).includes('Basic');
                }).length;
                if (nonbasic > 0) {
                    actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: pid, amount: nonbasic, sourceId: self.id } });
                }
            }
            return actions;
        },
    },
};
