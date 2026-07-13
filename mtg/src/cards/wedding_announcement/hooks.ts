/** Bespoke hooks for wedding_announcement (data half in card.json) — an
 *  end-step counter saga-alike that transforms at three invitations
 *  (jennifer_walters' plain transformTo; the attack test reads the
 *  creatures_attacked_this_turn tally — the state-law facts tier). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, transformTo } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    festivities: {
        on: 'END_STEP_BEGAN',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller || action.payload?.playerId !== controller) return [];
            const invitations = ((self.counters?.invitation as number | undefined) ?? 0) + 1;
            const actions: GameAction[] = [
                modifyEntityCounter({ entityId: self.id, counterKey: 'invitation', operation: 'add', value: 1 }),
            ];
            if ((state.counters.creatures_attacked_this_turn ?? 0) >= 2
                && state.turnState.activePlayerId === controller) {
                actions.push({ type: 'DRAW_CARD', payload: { playerId: controller } });
            } else {
                actions.push(...mintCreatureTokens(state, 'human_token', controller, 1, { uniq: index }));
            }
            if (invitations >= 3) actions.push(...transformTo(state, self.id, 'wedding_festivity'));
            return actions;
        },
    },
};
