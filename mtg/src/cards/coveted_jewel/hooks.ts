/** Bespoke hooks for coveted_jewel — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainControl } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                draw3: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if (action.payload?.entityId !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? [{ type: 'DRAW_CARD', payload: { playerId: controller, count: 3 } }] : [];
                    },
                },
                steal: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                        if (p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        // "attack YOU": the Jewel's controller is the damaged player.
                        if (!controller || p.targetId !== controller) return [];
                        const active = state.turnState.activePlayerId!;
                        if (active === controller) return [];
                        // Batch-safe: several unblocked attackers connecting fire this
                        // trigger once EACH in one settle. Compute the active player's
                        // full set of unblocked attackers aimed at us (attackTarget ''
                        // = the defending player) and act only for the lowest-id one,
                        // so "one or more … draws three / gains control" fires once.
                        const unblocked = (state.fields.battlefield[active] || [])
                            .filter(c => c.counters?.attacking && !c.counters?.blocked
                                && ((c.counters?.attackTarget as string | undefined) || '') === '')
                            .map(c => c.id).sort();
                        if (unblocked.length === 0 || p.sourceId !== unblocked[0]) return [];
                        return [
                            { type: 'DRAW_CARD', payload: { playerId: active, count: 3 } },
                            ...gainControl(state, self.id, active),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'tapped', operation: 'set', value: false }),
                        ];
                    },
                },
            };
