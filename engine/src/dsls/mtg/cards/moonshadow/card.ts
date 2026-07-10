import { findEntity, getBehaviorByTemplateId, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, isPermanentType } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

/**
         * Moonshadow — {B} 7/7 Elemental. Menace. Enters with six −1/−1
         * counters (a 1/1 on arrival). "Whenever one or more permanent cards
         * are put into your graveyard from anywhere while this creature has a
         * −1/−1 counter on it, remove a −1/−1 counter." First client of
         * CARD_PUT_INTO_GRAVEYARD. DEVIATION: this engine dispatches one event
         * per card (each graveyard-bound move is its own MOVE_ENTITY), so a
         * single multi-card fill (e.g. mill 3) removes one counter PER card
         * rather than one for the whole batch — there is no graveyard-fill
         * batching primitive. Noted; grows Moonshadow slightly faster.
         */
export const moonshadow = {
            id: 'moonshadow', name: 'Moonshadow', types: ['creature'], manaCost: 'B',
            text: 'Menace. This creature enters with six -1/-1 counters on it. Whenever one or more permanent cards are put into your graveyard from anywhere while this creature has a -1/-1 counter on it, remove a -1/-1 counter from this creature.',
            colors: ['B'], subtypes: ['Elemental'], power: 7, toughness: 7, menace: true,
            triggers: {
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
            },
        } satisfies MtgCardDef;
