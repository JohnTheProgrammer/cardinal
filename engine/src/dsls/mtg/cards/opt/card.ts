import { concealEntity, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/**
         * Opt — "Scry 1. Draw a card." The second pending-choice client, and the
         * other half of the criterion: the decision (top or bottom?) depends on
         * information REVEALED MID-RESOLUTION — the identity of the top card —
         * so it can't be front-loaded into the cast payload even though it's the
         * caster's own decision. The draw is sequenced AFTER the scry by living
         * in the choice's continuation. (What the chooser may SEE is a
         * client/visibility concern, not a rules one — the engine enforces scry
         * on full state regardless.)
         */
export const opt = {
            id: 'opt', name: 'Opt', types: ['instant'], manaCost: 'U',
            text: 'Scry 1. Draw a card.',
            resolveEffect: (state, _instance, controllerId) => {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
