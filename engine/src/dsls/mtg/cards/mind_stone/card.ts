import { MtgCardDef } from '../../types.js';

export const mind_stone = {
            id: 'mind_stone', name: 'Mind Stone', types: ['artifact'], manaCost: '2',
            text: '{T}: Add {C}. {1}, {T}, Sacrifice this artifact: Draw a card.',
            producesMana: 'C',
            abilities: {
                crack: {
                    name: 'Mind Stone: draw a card', manaCost: '1', tapCost: true, sacrificeSourceCost: true,
                    resolveEffect: (_s, _i, controllerId, _t) => [{ type: 'DRAW_CARD', payload: { playerId: controllerId } }],
                },
            },
        } satisfies MtgCardDef;
