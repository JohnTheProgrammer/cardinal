import { MtgCardDef } from '../../types.js';

export const blood_token = {
            id: 'blood_token', name: 'Blood', types: ['artifact'], isToken: true,
            text: '{1}, {T}, Discard a card, Sacrifice this token: Draw a card.', subtypes: ['Blood'],
            abilities: {
                bleed: {
                    name: 'Blood: discard a card, draw a card', manaCost: '1', tapCost: true,
                    costComponents: { discard: { count: 1 } }, sacrificeSourceCost: true,
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } },
                    ],
                },
            },
        } satisfies MtgCardDef;
