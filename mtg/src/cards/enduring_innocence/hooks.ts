/** Bespoke hooks for enduring_innocence — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction, GameState } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                // "Whenever ONE OR MORE other creatures ... with power 2 or less
                // enter, draw a card. This ability triggers only once each turn."
                // coalesceBatch (CR 603.2a) collapses one batch of simultaneous
                // entries to a single firing (Esika's two Cats → one draw); the
                // `activations_flock` latch caps it across separate batches in the
                // turn. A snapshot-read latch alone double-fired within a batch.
                flock: {
                    on: 'PERMANENT_ENTERED',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if (self.counters?.activations_flock) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        const qualifies = batch.some(a => {
                            const enteredId = a.payload?.entityId as string | undefined;
                            if (!enteredId || enteredId === self.id) return false;
                            const entered = (state.fields.battlefield[controller] || []).find(c => c.id === enteredId);
                            return !!entered && isCreatureNow(state, entered) && calculatePower(state, entered) <= 2;
                        });
                        if (!qualifies) return [];
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'activations_flock', operation: 'set', value: 1 }),
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                        ];
                    },
                },
                endure: {
                    on: 'CREATURE_DIED',
                    looksBack: true,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if ((self as MtgCardInstance).counters?.enduringSpent === true) return [];
                        const owner = ((self as MtgCardInstance).owner as string | undefined)
                            ?? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!owner) return [];
                        return [
                            ...enterBattlefield(state, self as MtgCardInstance, owner),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'enduringSpent', operation: 'set', value: true }),
                        ];
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                // After enduring back: an enchantment only (layer 4, keyed to
                // the spent stamp — the reconfigure shape).
                spent_form: {
                    modifyTypes: (types: string[], _s: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance) =>
                        target.counters?.enduringSpent === true ? types.filter(t => t !== 'creature') : types,
                },
            };
