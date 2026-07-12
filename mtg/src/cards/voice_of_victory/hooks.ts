/** Bespoke hooks for voice_of_victory — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity, modifyEntityCounter, removeEffect } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield } from '../../utils.js';
import { placeEntity } from '../../writes.js';

export const prohibitCast: NonNullable<MtgCardDef['prohibitCast']> = (state, casterId, _card) => {
                const owner = state.players.find(p =>
                    (state.fields.battlefield[p] || []).some(c => c.entityId === 'voice_of_victory' && c.counters?.abilitiesLost !== true));
                if (!owner || casterId === owner) return null;
                return state.turnState.activePlayerId === owner
                    ? "Voice of Victory: opponents can't cast spells during its controller's turn." : null;
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                mobilize: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const { base: seq, bump } = mintFromSeq(state, 3);
                        // Fold the firing `index` into the token ids: two Voices declared
                        // in ONE DECLARE_ATTACKERS batch mint against the same entity_seq
                        // snapshot (spec §4.1a) — without the suffix their ids collide at
                        // PLACE_ENTITY (the mintTokens `uniq` convention).
                        const ids = [0, 1].map(i => `token_warrior_red_token_${controller}_${seq + i}_${index}`);
                        return [
                            bump,
                            ...ids.flatMap(id => [
                                placeEntity({ entity: { id, entityId: 'warrior_red_token', name: 'Warrior', types: ['creature'], isToken: true, owner: controller }, toField: 'battlefield', toPlayerId: controller }),
                                ...enterBattlefield(state, { id, entityId: 'warrior_red_token' }, controller, { placed: true }),
                                modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: true }),
                                modifyEntityCounter({ entityId: id, counterKey: 'attacking', operation: 'set', value: true }),
                            ]),
                            // Sacrificed at the beginning of the next end step.
                            addEffect({ effect: {
                                instanceId: `mobilize_${self.id}_${seq + 2}_${index}`,
                                sourceInstanceId: controller, sourceTemplateId: 'voice_of_victory',
                                kind: 'trigger', key: 'demobilize', order: 0,
                                counters: { tokens: JSON.stringify(ids) },
                            } }),
                        ];
                    },
                },
                demobilize: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    // Act on THIS firing's own row (player-anchored — two Voices
                    // share the player anchor, so `.find` grabbed the first for
                    // both; the threaded `effect` disambiguates, spec §4.1a).
                    handle: (state, _self, _action, _index, effect) => {
                        const ids = JSON.parse(effect.counters!.tokens as string) as string[];
                        return [
                            removeEffect({ instanceId: effect.instanceId }),
                            ...ids.flatMap(id => {
                                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
                                return loc && loc.fieldName === 'battlefield'
                                    ? [{ type: 'CREATURE_DIED', payload: { entityId: id, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } } as GameAction]
                                    : [];
                            }),
                        ];
                    },
                },
            };
