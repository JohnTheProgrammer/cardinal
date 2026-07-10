import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, targetCreature } from '../../utils.js';
import { placeEntity } from '../../writes.js';

export const glimmer_lens = {
            id: 'glimmer_lens', name: 'Glimmer Lens', types: ['artifact'], manaCost: '1W',
            text: 'For Mirrodin! Whenever equipped creature and at least one other creature attack, draw a card. Equip {1}{W}',
            subtypes: ['Equipment'],
            triggers: {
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
            },
            abilities: {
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
            },
        } satisfies MtgCardDef;
