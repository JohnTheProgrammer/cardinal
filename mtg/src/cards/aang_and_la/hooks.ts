/** Bespoke hooks for aang_and_la — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                tide: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        // Snapshot semantics: attackers just tapped in this very
                        // action's batch, so they count.
                        return (state.fields.battlefield[controller] || [])
                            .filter(c => isCreatureNow(state, c) && c.counters?.tapped === true)
                            .map(c => modifyEntityCounter({ entityId: c.id, counterKey: 'plus1', operation: 'add', value: 1 }));
                    },
                },
            };
