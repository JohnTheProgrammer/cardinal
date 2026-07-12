/** Bespoke hooks for fastbond — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                overreach: {
                    on: 'PLAY_LAND',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        // By the time this trigger fires, the PLAY_LAND batch's own
                        // lands_played_this_turn increment has already applied — so
                        // a value >= 2 means THIS land wasn't the first played.
                        if ((state.counters.lands_played_this_turn[controller] ?? 0) < 2) return [];
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: controller, amount: 1, sourceId: 'fastbond' } }];
                    },
                },
            };
