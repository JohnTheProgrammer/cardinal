/** Bespoke hooks for fallen_shinobi — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, modifyEntityCounter, revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                // Mint a stack ability so the top-two read happens at RESOLUTION
                // against LIVE state (CR 603.3). Two Shinobis hitting in one
                // combat-damage batch mint two abilities that resolve one at a
                // time, each re-reading the defender's top two — so they steal
                // four DISTINCT cards, not the same pair twice (a fire-time slice
                // against one shared snapshot double-read the top).
                heist: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                        if (p.sourceId !== self.id || p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('fallen_shinobi', 'heist_resolve'), self.id, controller, [], index, { victim: p.targetId });
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                heist_resolve: {
                    name: 'Fallen Shinobi: exile the top two cards — play them free until end of turn',
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const victim = instance.counters?.victim as string | undefined;
                        if (!controller || !victim) return [];
                        const top2 = (state.fields.deck[victim] || []).slice(0, 2);
                        if (top2.length === 0) return [];
                        const ids = top2.map(c => c.id);
                        return [
                            revealEntity({ entityIds: ids, toPlayers: 'all' }),
                            ...top2.flatMap(c => [
                                modifyEntityCounter({ entityId: c.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                                modifyEntityCounter({ entityId: c.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                                modifyEntityCounter({ entityId: c.id, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                                modifyEntityCounter({ entityId: c.id, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                                moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: controller }),
                            ]),
                            // Exile is public by default, so the moves above already
                            // make these visible to everyone — retract the now-moot
                            // reveals-store records (a no-op for visibility, tidy for
                            // the reveals store).
                            concealEntity({ entityIds: ids }),
                        ];
                    },
                },
            };
