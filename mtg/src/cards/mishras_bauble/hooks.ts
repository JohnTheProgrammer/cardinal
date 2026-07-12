/** Bespoke hooks for mishras_bauble — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, concealEntity, removeEffect, revealEntity } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
                            // The look HOLDS open behind an acknowledge choice
                            // (batch 7 G sibling of Urza's Bauble: reveal+conceal
                            // in one batch gave the client no moment to show the
                            // card). Reveal with the post, conceal in the
                            // continuation — the Opt reference pattern; the
                            // choice params name the card for decision-info.
                            ...(top ? [
                                revealEntity({ entityIds: [top.id], toPlayers: [controllerId] }),
                                ...postChoice(state, choiceTemplateId('mishras_bauble', 'look'), controllerId, { cardId: top.id }, top.id),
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                look: {
                    name: "Mishra's Bauble — the top card of their library",
                    validateAnswer: (_state, _choice, answer) =>
                        (typeof answer === 'object' && answer !== null && (answer as { done?: unknown }).done === true)
                        || 'Answer must be { done: true }.',
                    enumerateAnswers: () => [{ done: true }],
                    resolveChoice: (_state, choice, _answer) => {
                        const cardId = choice.counters?.cardId as string | undefined;
                        return cardId ? [concealEntity({ entityIds: [cardId] })] : [];
                    },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
                        const rows = (state.effects ?? []).filter(e => e.key === 'delayed_draw' && e.sourceInstanceId === self.id && e.sourceTemplateId === 'mishras_bauble');
                        const row = rows[index] ?? rows[0];
                        if (!row) return [];
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            { type: 'DRAW_CARD', payload: { playerId: row.counters!.player as string } },
                        ];
                    },
                },
            };
