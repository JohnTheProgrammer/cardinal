/** Bespoke hooks for urzas_bauble — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, concealEntity, generateRandom, removeEffect, revealEntity } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { cardContinuation, postChoice } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                glimpse: {
                    name: "Urza's Bauble: glimpse, draw next upkeep",
                    tapCost: true, sacrificeSourceCost: true,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires one target player.',
                    resolveEffect: (state, _instance, controllerId, targets) => {
                        const { base: seq, bump } = mintFromSeq(state);
                        const handN = (state.fields.hand[targets[0]!] || []).length;
                        return [
                            // A random card in their hand: seeded pick, then the
                            // continuation REVEALS it to the peeker and posts the
                            // acknowledge choice that HOLDS the look open (batch
                            // 7 G: reveal+conceal in one batch gave the client no
                            // moment to show anything — the decision-information
                            // convention wants reveal with the post, conceal in
                            // the continuation, like Opt).
                            ...(handN > 0 ? [generateRandom({
                                spec: { mode: 'int', min: 0, max: handN - 1 },
                                // roll follow-up lives ON this card (CARD_CONTINUATION
                                // trampoline — the registry's REVEAL_RANDOM_HAND_CARD
                                // was the last card-flavored continuation, migrated
                                // per the user's long-standing refactor note)
                                then: cardContinuation('urzas_bauble', 'reveal', { playerId: targets[0]!, toPlayer: controllerId }),
                            })] : []),
                            bump,
                            // Delayed draw: OWN effect row + OWN trigger def below
                            // (batch 7 G: this borrowed mishras_bauble's template
                            // id — load-bearing for the firing, but the stack
                            // pseudo-entity then wore the WRONG CARD's face; the
                            // controller anchor in sourceInstanceId is by design).
                            addEffect({ effect: {
                                instanceId: `bauble_draw_${controllerId}_${seq}`,
                                sourceInstanceId: controllerId, sourceTemplateId: 'urzas_bauble',
                                kind: 'trigger', key: 'delayed_draw', order: 0,
                                counters: { player: controllerId },
                            } }),
                        ];
                    },
                },
            };

export const continuations: NonNullable<MtgCardDef['continuations']> = {
                /** GENERATE_RANDOM follow-up: `_random` indexes the target's
                 *  hand; that card is revealed to EXACTLY the two involved
                 *  players and the acknowledge choice holds the look open
                 *  (reveal with the post, conceal in the continuation — the
                 *  Opt reference; batch 7 G / batch 9 E). */
                reveal: (state, action) => {
                    const p = action.payload as { playerId: string; toPlayer: string; _random?: number };
                    const hand = state.fields.hand[p.playerId] || [];
                    const card = hand[Math.min(p._random ?? 0, hand.length - 1)];
                    return card
                        ? [
                            revealEntity({ entityIds: [card.id], toPlayers: [...new Set([p.toPlayer, p.playerId])] }),
                            ...postChoice(state, choiceTemplateId('urzas_bauble', 'peek'), p.toPlayer, { cardId: card.id }, card.id),
                        ]
                        : [];
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                peek: {
                    name: "Urza's Bauble — a random card from their hand",
                    // Decision-information: the params NAME the card (`cardId`),
                    // so the generic VISIBILITY invariant proves the chooser can
                    // resolve it while the reveal is open, and the client's
                    // contextCards resolver renders the face automatically.
                    validateAnswer: (_state, _choice, answer) =>
                        (typeof answer === 'object' && answer !== null && (answer as { done?: unknown }).done === true)
                        || 'Answer must be { done: true }.',
                    enumerateAnswers: () => [{ done: true }],
                    resolveChoice: (_state, choice, _answer) => {
                        const cardId = choice.counters?.cardId as string | undefined;
                        // The look is over: retract the reveal in the continuation.
                        return cardId ? [concealEntity({ entityIds: [cardId] })] : [];
                    },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                delayed_draw: {
                    on: 'UPKEEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, index) => {
                        // Mirror of mishras_bauble's row consumption (see that
                        // card for the simultaneity-law index rationale). The
                        // template filter keeps the two baubles' rows apart even
                        // though both anchor on the same controller.
                        const rows = (state.effects ?? []).filter(e => e.key === 'delayed_draw' && e.sourceInstanceId === self.id && e.sourceTemplateId === 'urzas_bauble');
                        const row = rows[index] ?? rows[0];
                        if (!row) return [];
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            { type: 'DRAW_CARD', payload: { playerId: row.counters!.player as string } },
                        ];
                    },
                },
            };
