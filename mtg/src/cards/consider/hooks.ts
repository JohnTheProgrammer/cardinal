/** Bespoke hooks for consider — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { surveil } from '../surveil/card.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const top = (state.fields.deck[controllerId] || [])[0];
                if (!top) return [{ type: 'DRAW_CARD', payload: { playerId: controllerId } }];
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: 1, toPlayers: [controllerId] }),
                    ...postChoice(state, choiceTemplateId('consider', 'surveil'), controllerId, { cardId: top.id }, instance.id),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                // Surveil 1, then draw. The surveil reuses the shared surveil-1
                // template `surveil` (the boolean bin-or-keep encoding — surveil_bin
                // is the surveil-2+ partition form; surveil 1 has no ordering to do).
                // Delegated, not copied. The draw is folded into the continuation
                // because it MUST follow the surveil (it reads the post-surveil top of
                // library); the shared `surveil` template carries no draw rider and is
                // out of this card's edit scope, so this thin wrapper appends it.
                surveil: {
                    name: 'Consider: surveil 1 (bin the top card or keep it), then draw',
                    validateAnswer: (state, choice, answer) =>
                        surveil.validateAnswer(state, choice, answer),
                    resolveChoice: (state, choice, answer, chooserId) => [
                        ...surveil.resolveChoice(state, choice, answer, chooserId),
                        { type: 'DRAW_CARD', payload: { playerId: chooserId } } as GameAction,
                    ],
                },
            };
