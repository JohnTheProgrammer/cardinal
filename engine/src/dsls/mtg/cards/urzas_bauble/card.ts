import { addEffect, generateRandom } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef } from '../../types.js';

export const urzas_bauble = {
            id: 'urzas_bauble', name: "Urza's Bauble", types: ['artifact'], manaCost: '0',
            text: "{T}, Sacrifice this artifact: Look at a card at random in target player's hand. You draw a card at the beginning of the next turn's upkeep.",
            abilities: {
                glimpse: {
                    name: "Urza's Bauble: glimpse, draw next upkeep",
                    tapCost: true, sacrificeSourceCost: true,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires one target player.',
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const { base: seq, bump } = mintFromSeq(state);
                        const handN = (state.fields.hand[targets[0]!] || []).length;
                        return [
                            // A random card in their hand: seeded pick, then a
                            // continuation reveals that index to the peeker.
                            ...(handN > 0 ? [generateRandom({
                                spec: { mode: 'int', min: 0, max: handN - 1 },
                                then: { type: 'REVEAL_RANDOM_HAND_CARD', payload: { playerId: targets[0]!, toPlayer: controllerId } },
                            })] : []),
                            bump,
                            addEffect({ effect: {
                                instanceId: `bauble_draw_${controllerId}_${seq}`,
                                sourceInstanceId: controllerId, sourceTemplateId: 'mishras_bauble',
                                kind: 'trigger', key: 'delayed_draw', order: 0,
                                counters: { player: controllerId },
                            } }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
