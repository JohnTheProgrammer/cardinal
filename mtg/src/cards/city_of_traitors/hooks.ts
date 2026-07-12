/** Bespoke hooks for city_of_traitors — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                treachery: {
                    on: 'PLAY_LAND',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        if ((action.payload?.cardId as string | undefined) === self.id) return [];
                        return [moveEntity({ entityId: self.id, toField: 'graveyard', toPlayerId: (self.owner as string | undefined) ?? controller })];
                    },
                },
            };
