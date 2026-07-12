/** Bespoke hooks for mana_drain — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, getCardBehavior, removeEffect } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { addFloatingMana, manaValue } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const spell = state.fields.stack.find(c => c.id === targets[0]);
                const mv = spell ? manaValue(getCardBehavior(getMtgDsl(), spell)) : 0;
                const { base: seq, bump } = mintFromSeq(state);
                return [
                    { type: 'SPELL_COUNTERED', payload: { targetId: targets[0]! } },
                    ...(mv > 0 ? [bump, addEffect({ effect: {
                        instanceId: `drain_gift_${controllerId}_${seq}`,
                        sourceInstanceId: controllerId, sourceTemplateId: 'mana_drain',
                        kind: 'trigger', key: 'drain_gift', order: 0,
                        counters: { player: controllerId, amount: mv },
                    } })] : []),
                ];
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                drain_gift: {
                    on: ['MAIN1_BEGAN', 'MAIN2_BEGAN'],
                    dynamicOnly: true,
                    // Act on THIS firing's own row (player-anchored — two Mana
                    // Drains share the player anchor, so `.find` grabbed the first
                    // for both; the threaded `effect` disambiguates, spec §4.1a).
                    handle: (_state, _self, action, _index, effect) => {
                        if (action.payload?.playerId !== effect.counters?.player) return [];
                        const player = effect.counters!.player as string;
                        const amount = effect.counters!.amount as number;
                        return [
                            removeEffect({ instanceId: effect.instanceId }),
                            addFloatingMana(player, 'C'.repeat(amount)),
                        ];
                    },
                },
            };
