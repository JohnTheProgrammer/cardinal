import { addEffect, getCardBehavior, removeEffect } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { addFloatingMana, manaValue, targetStackSpell } from '../../utils.js';

export const mana_drain = {
            id: 'mana_drain', name: 'Mana Drain', types: ['instant'], manaCost: 'UU',
            text: "Counter target spell. At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value.",
            validateTargets: targetStackSpell(),
            resolveEffect: (state, instance, controllerId, targets) => {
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
            },
            triggers: {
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
            },
        } satisfies MtgCardDef;
