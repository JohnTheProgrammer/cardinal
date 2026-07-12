/** Bespoke hooks for mana_crypt — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, generateRandom } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                gamble: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        // Seeded flip: 0 = lost → 3 damage (COIN_FLIP_DAMAGE).
                        return [generateRandom({
                            spec: { mode: 'int', min: 0, max: 1 },
                            then: { type: 'COIN_FLIP_DAMAGE', payload: { playerId: controller, amount: 3, sourceId: self.id } },
                        })];
                    },
                },
            };
