/** Bespoke hooks for moonshadow — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getBehaviorByTemplateId, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, isPermanentType } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                // "Enters with six −1/−1 counters" — the ETB self-counter idiom
                // (no enterCounters on the enterBattlefield chokepoint for a
                // hardcast/reanimated card). −6 plus1 nets a 1/1 on arrival.
                seed: {
                    on: 'PERMANENT_ENTERED',
                    handle: (state, self, action) => {
                        if (action.payload?.entityId !== self.id) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: -6 })];
                    },
                },
                // "Whenever ONE OR MORE permanent cards are put into your
                // graveyard from anywhere ... remove A −1/−1 counter" — a fixed
                // output per batch (CR 603.2a), so coalesce and remove exactly
                // one. The per-item condition ("permanent" + "your graveyard")
                // is checked across the whole matched set, not the first action.
                feed: {
                    on: 'CARD_PUT_INTO_GRAVEYARD',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        // "while this creature has a −1/−1 counter" (net plus1 < 0).
                        if (((loc.entity as MtgCardInstance).counters?.plus1 as number | undefined ?? 0) >= 0) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        const anyPermanentToMyGraveyard = batch.some(a => {
                            const p = a.payload as { toPlayerId?: string; templateId?: string } | undefined;
                            if (!p || p.toPlayerId !== loc.playerId || !p.templateId) return false; // "your graveyard"
                            return getBehaviorByTemplateId(getMtgDsl(), p.templateId).types.some(t => isPermanentType(t)); // "permanent cards"
                        });
                        if (!anyPermanentToMyGraveyard) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })];
                    },
                },
            };
