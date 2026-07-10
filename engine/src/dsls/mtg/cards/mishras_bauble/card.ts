import { addEffect, concealEntity, removeEffect, revealEntity } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef } from '../../types.js';

export const mishras_bauble = {
            id: 'mishras_bauble', name: "Mishra's Bauble", types: ['artifact'], manaCost: '0',
            text: "{T}, Sacrifice this artifact: Look at the top card of target player's library. Draw a card at the beginning of the next turn's upkeep.",
            abilities: {
                peek: {
                    name: "Mishra's Bauble: peek, draw next upkeep",
                    tapCost: true, sacrificeSourceCost: true,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires one target player.',
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const { base: seq, bump } = mintFromSeq(state);
                        const top = (state.fields.deck[targets[0]!] || [])[0];
                        return [
                            // A momentary look with no decision window — reveal
                            // and conceal in the SAME batch, so the state doesn't
                            // carry a permanent hole into that library (the
                            // phantom-reveal class).
                            ...(top ? [
                                revealEntity({ entityIds: [top.id], toPlayers: [controllerId] }),
                                concealEntity({ entityIds: [top.id] }),
                            ] : []),
                            bump,
                            // Delayed draw: a one-shot row on the NEXT upkeep
                            // (whoever's turn it is — "the next turn's upkeep").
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
            triggers: {
                delayed_draw: {
                    on: 'UPKEEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, index) => {
                        // Multiple delayed-draw rows share the controller anchor
                        // (`sourceInstanceId`), so every firing in this settle pass
                        // sees the SAME snapshot. A `.find` would make both firings
                        // pick — and double-remove — row[0], orphaning the rest.
                        // Consume the row at this firing's ordinal (the simultaneity
                        // law's index construction) so N rows fire N independent draws.
                        const rows = (state.effects ?? []).filter(e => e.key === 'delayed_draw' && e.sourceInstanceId === self.id);
                        const row = rows[index] ?? rows[0];
                        if (!row) return [];
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            { type: 'DRAW_CARD', payload: { playerId: row.counters!.player as string } },
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
