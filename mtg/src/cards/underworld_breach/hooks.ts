/** Bespoke hooks for underworld_breach — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                closing: {
                    on: 'END_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, _action, _index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [moveEntity({ entityId: self.id, toField: 'graveyard', toPlayerId: (self.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            };
