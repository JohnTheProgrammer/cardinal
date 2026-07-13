/** Bespoke hooks for rest_in_peace (data half in card.json): the ETB
 *  graveyard sweep. The standing lockdown is the rest_in_peace_lockdown
 *  MTG_REPLACEMENTS entry — every graveyard arrival funnels through
 *  MOVE_ENTITY toField:'graveyard', so ONE rewrite covers deaths, discards,
 *  mills, sacrifices, and countered spells alike. */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    sweep: {
        on: 'PERMANENT_ENTERED',
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const actions: GameAction[] = [];
            for (const pid of state.players) {
                for (const card of state.fields.graveyard[pid] || []) {
                    actions.push(moveEntity({ entityId: card.id, toField: 'exile', toPlayerId: pid }));
                }
            }
            return actions;
        },
    },
};
