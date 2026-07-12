/** Bespoke hooks for forth_eorlingas — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { becomeMonarch, mintCreatureTokens } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                const actions: GameAction[] = [];
                if (x > 0) actions.push(...mintCreatureTokens(state, 'knight_token', controllerId, x));
                // Player-anchored (sweep-proof, alwaysLiveAnchors) delayed trigger,
                // uniquely keyed on this spell instance so two copies don't collide;
                // self-expires at cleanup (untilEndOfTurn).
                actions.push(addEffect({ effect: {
                    instanceId: `eorlingas_monarch_${instance.id}`,
                    sourceInstanceId: controllerId,
                    sourceTemplateId: 'forth_eorlingas',
                    kind: 'trigger', key: 'eorlingas_monarch', order: 0,
                    counters: { untilEndOfTurn: true },
                } }));
                return actions;
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                eorlingas_monarch: {
                    on: 'DAMAGE_DEALT',
                    dynamicOnly: true,
                    coalesceBatch: true,
                    handle: (state, self, action) => {
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        // self.id is the player-anchor (the controller): only YOUR
                        // creatures' combat damage to a player crowns you — and one
                        // qualifying hit anywhere in the batch is ONE crowning.
                        const qualifies = batch.some(a => {
                            const p = a.payload as { targetId?: string; sourceId?: string; combat?: boolean };
                            if (p.combat !== true || !p.targetId || !state.players.includes(p.targetId) || !p.sourceId) return false;
                            return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.sourceId)?.playerId === self.id;
                        });
                        return qualifies ? becomeMonarch(state, self.id) : [];
                    },
                },
            };
