/** Bespoke hooks for glimmer_lens — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, targetCreature } from '../../utils.js';
import { placeEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                for_mirrodin: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const { base: seq, bump } = mintFromSeq(state);
                        const rebelId = `token_rebel_token_${controller}_${seq}`;
                        return [
                            bump,
                            placeEntity({ entity: { id: rebelId, entityId: 'rebel_token', name: 'Rebel', types: ['creature'], isToken: true, owner: controller }, toField: 'battlefield', toPlayerId: controller }),
                            ...enterBattlefield(state, { id: rebelId, entityId: 'rebel_token' }, controller, { placed: true }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'attachedTo', operation: 'set', value: rebelId }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'attachedSeq', operation: 'set', value: seq }),
                        ];
                    },
                },
                focus: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const attackers = (action.payload?.attackerIds as string[] | undefined) ?? [];
                        const host = (self as MtgCardInstance).counters?.attachedTo as string | undefined;
                        if (!host || !attackers.includes(host) || attackers.length < 2) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? [{ type: 'DRAW_CARD', payload: { playerId: controller } }] : [];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                equip: {
                    name: 'Glimmer Lens: equip', manaCost: '1W', sorceryOnly: true,
                    validateTargets: targetCreature('a creature you control', { controller: 'self' }),
                    resolveEffect: (state, instance, _c, targets) => {
                        const source = instance.counters!.source as string;
                        if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName !== 'battlefield') return [];
                        return [
                            modifyEntityCounter({ entityId: source, counterKey: 'attachedTo', operation: 'set', value: targets[0]! }),
                            modifyEntityCounter({ entityId: source, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number }),
                        ];
                    },
                },
            };
