import { MtgCardDef } from '../../types.js';

export const clue_token = {
            id: 'clue_token', name: 'Clue', types: ['artifact'], isToken: true,
            text: '{2}, Sacrifice this token: Draw a card.', subtypes: ['Clue'],
            abilities: {
                solve: {
                    name: 'Clue: sacrifice, draw a card', manaCost: '2', sacrificeSourceCost: true,
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } },
                    ],
                },
            },
        } satisfies MtgCardDef;
