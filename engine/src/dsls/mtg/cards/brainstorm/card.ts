import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const brainstorm = {
            id: 'brainstorm', name: 'Brainstorm', types: ['instant'], manaCost: 'U',
            text: 'Draw three cards, then put two cards from your hand on top of your library in any order.',
            resolveEffect: (state, instance, controllerId, _targets) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 3 } },
                ...postChoice(state, choiceTemplateId('brainstorm', 'putback'), controllerId, {}, instance.id),
            ],
            choices: {
                putback: {
                    name: 'Brainstorm: put two cards on top of your library (first goes on top)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const back = (answer as { back?: unknown })?.back;
                        if (!Array.isArray(back) || back.length !== 2 || back.some(c => typeof c !== 'string')
                            || new Set(back).size !== 2) {
                            return 'Answer must be { back: [<card id>, <card id>] } (two distinct cards; first ends on top).';
                        }
                        for (const id of back as string[]) {
                            if (!(state.fields.hand[chooserId] || []).some(c => c.id === id)) return `'${id}' is not in your hand.`;
                        }
                        return true;
                    },
                    // `{back: [2 distinct hand ids]}` — an id-array the generic soup
                    // never brews; enumerate C(hand, 2). (Order within the pair only
                    // decides which ends topmost; validateAnswer accepts either, so an
                    // index-ordered pair is always legal and the client picks the order.)
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, 2).map(back => ({ back }));
                    },
                    // Insert in reverse so back[0] ends topmost.
                    resolveChoice: (_state, _choice, answer, chooserId) =>
                        (answer as { back: string[] }).back.slice().reverse().map(id =>
                            moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId, index: 0 })),
                },
            },
        } satisfies MtgCardDef;
