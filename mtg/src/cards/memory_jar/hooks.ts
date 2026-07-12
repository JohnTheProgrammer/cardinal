/** Bespoke hooks for memory_jar — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, removeEffect, setEntityVisibility } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                shatter_memory: {
                    name: 'Memory Jar: seven fresh cards until end step',
                    tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (state, instance, controllerId, _t) => {
                        const { base: seq, bump } = mintFromSeq(state);
                        const stash: Record<string, string[]> = {};
                        const actions: GameAction[] = [bump];
                        for (const pid of state.players) {
                            const hand = (state.fields.hand[pid] || []).map(c => c.id);
                            stash[pid] = hand;
                            for (const id of hand) {
                                // Face down to its owner: exile is public, so a
                                // per-entity override (set while still in the
                                // hidden hand) hides each card from everyone else.
                                actions.push(setEntityVisibility({ entityId: id, visibility: [pid] }));
                                actions.push(moveEntity({ entityId: id, toField: 'exile', toPlayerId: pid }));
                            }
                            actions.push({ type: 'DRAW_CARD', payload: { playerId: pid, count: 7 } });
                        }
                        actions.push(addEffect({ effect: {
                            instanceId: `jar_return_${controllerId}_${seq}`,
                            sourceInstanceId: controllerId, sourceTemplateId: 'memory_jar',
                            kind: 'trigger', key: 'jar_return', order: 0,
                            counters: { stash: JSON.stringify(stash) },
                        } }));
                        return actions;
                    },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                jar_return: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'jar_return' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const stash = JSON.parse(row.counters!.stash as string) as Record<string, string[]>;
                        const actions: GameAction[] = [removeEffect({ instanceId: row.instanceId })];
                        for (const pid of state.players) {
                            for (const c of state.fields.hand[pid] || []) {
                                // Memory Jar's ability is controlled by its
                                // activator (self.id, the row's controller-stamped
                                // source) — so an opponent's Jar can't force a
                                // Tamiyo controller to discard (they keep the seven
                                // drawn cards AND get their exiled hand back).
                                actions.push({ type: 'DISCARD_CARD', payload: { playerId: pid, cardId: c.id, causedBy: self.id } });
                            }
                            for (const id of stash[pid] ?? []) {
                                if ((state.fields.exile[pid] || []).some(c => c.id === id)) {
                                    // Turn face up again as it returns to hand.
                                    actions.push(setEntityVisibility({ entityId: id, visibility: null }));
                                    actions.push(moveEntity({ entityId: id, toField: 'hand', toPlayerId: pid }));
                                }
                            }
                        }
                        return actions;
                    },
                },
            };
