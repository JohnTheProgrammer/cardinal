/** Bespoke hooks for opt — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _instance, controllerId) => {
                // Scry with an empty library is vacuous: skip straight to the
                // draw (which latches the decking loss, CR 704.5c).
                if ((state.fields.deck[controllerId] || []).length === 0) {
                    return [{ type: 'DRAW_CARD', payload: { playerId: controllerId } }];
                }
                return [
                    // "Look at the top card" made real: the library is hidden
                    // even from its owner, so the look IS a reveal-to-self —
                    // the chooser's view shows the card, the opponent's keeps
                    // the stub. Concealed again when the choice resolves.
                    revealEntity({
                        field: 'deck', fieldPlayerId: controllerId,
                        index: 0, amount: 1, toPlayers: [controllerId],
                    }),
                    ...postChoice(state, choiceTemplateId('opt', 'scry'), controllerId, {}, controllerId),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                scry: {
                    name: 'Scry 1 — keep the top card, or put it on the bottom?',
                    validateAnswer: (_state, _choice, answer) =>
                        (typeof answer === 'object' && answer !== null
                            && typeof (answer as { toBottom?: unknown }).toBottom === 'boolean')
                        || 'Answer must be { toBottom: boolean }.',
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const actions: GameAction[] = [];
                        // The library can't have changed since the choice was
                        // posted — the freeze admits only ACTIVATE_MANA_ABILITY and this
                        // submission — so the top card now is the card looked at.
                        const top = (state.fields.deck[chooserId] || [])[0];
                        if (top) {
                            if ((answer as { toBottom: boolean }).toBottom) {
                                // Index 0 is the top of the library; appending
                                // (no index) is the bottom.
                                actions.push(moveEntity({ entityId: top.id, toField: 'deck', toPlayerId: chooserId }));
                            }
                            // The look is over: retract the reveal — AFTER the
                            // move, so the chooser's own delta keeps the id of
                            // the card they watched go under. (What they SAW
                            // stays theirs to remember — client memory, not
                            // state.)
                            actions.push(concealEntity({ entityIds: [top.id] }));
                        }
                        actions.push({ type: 'DRAW_CARD', payload: { playerId: chooserId } });
                        return actions;
                    },
                },
            };
