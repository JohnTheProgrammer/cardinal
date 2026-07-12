/** Bespoke hooks for ephemerate — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity, modifyEntityCounter, removeEffect } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const actions: GameAction[] = [];
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (loc && loc.fieldName === 'battlefield') {
                    const perm = loc.entity as MtgCardInstance;
                    const owner = (perm.owner as string | undefined) ?? loc.playerId!;
                    actions.push(moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: owner }));
                    actions.push(...enterBattlefield(state, perm, owner));
                }
                // Rebound: the CAST-time stamp routes the resolution terminal
                // to exile; here we just register the next-upkeep recast row.
                if (instance.counters?.reboundOnResolve === true) {
                    const { base: seq, bump } = mintFromSeq(state);
                    actions.push(
                        bump,
                        addEffect({ effect: {
                            instanceId: `rebound_${instance.id}_${seq}`,
                            sourceInstanceId: instance.id, sourceTemplateId: 'ephemerate',
                            kind: 'trigger', key: 'rebound_recast', order: 0,
                            counters: { player: controllerId },
                        } }),
                    );
                }
                return actions;
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                rebound_recast: {
                    on: 'UPKEEP_BEGAN',
                    dynamicOnly: true,
                    inherited: true, // the anchor is the exiled card itself
                    handle: (state, self, action, index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'rebound_recast' && e.sourceInstanceId === self.id);
                        if (!row || action.payload?.playerId !== row.counters?.player) return [];
                        const player = row.counters!.player as string;
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            // The free recast is a cast window (madness's shape):
                            // stamp the grant + one-shot window, pose the choice.
                            modifyEntityCounter({ entityId: self.id, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'impulsePlayableBy', operation: 'set', value: player }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'castWindow', operation: 'set', value: state.turnState.turnNumber }),
                            ...postChoice(state, choiceTemplateId('ephemerate', 'rebound_window'), player, { card: self.id }, index),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                rebound_window: {
                    name: 'Rebound: cast it from exile for free? (or it stays exiled)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = answer as { cast?: Record<string, unknown> | null };
                        if (a.cast === null || a.cast === undefined) return true;
                        if (typeof a.cast !== 'object' || Array.isArray(a.cast)) {
                            return 'Answer must be { cast: <full CAST_SPELL payload> } or { cast: null }.';
                        }
                        if (a.cast.cardId !== choice.counters!.card) return `cast.cardId must be '${choice.counters!.card}'.`;
                        const guard = getMtgDsl().gameActions!.CAST_SPELL!.guard!;
                        return guard(state, { type: 'CAST_SPELL', playerId: chooserId, payload: { ...a.cast, window: true } }, { origin: 'internal' });
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const a = answer as { cast?: Record<string, unknown> | null };
                        if (!a.cast) return []; // declined: it stays in exile
                        return [{ type: 'CAST_SPELL', playerId: chooserId, payload: { ...a.cast, window: true } } as GameAction];
                    },
                },
            };
