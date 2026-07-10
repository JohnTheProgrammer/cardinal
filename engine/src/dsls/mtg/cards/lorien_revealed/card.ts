import { MtgCardDef } from '../../types.js';

export const lorien_revealed = {
            id: 'lorien_revealed', name: 'Lórien Revealed', types: ['sorcery'], manaCost: '3UU',
            text: 'Draw three cards. Islandcycling {1}.',
            cycling: { cost: '1', search: { subtypes: ['Island'] } },
            resolveEffect: (_s, _i, controllerId, _t) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 3 } },
            ],
        } satisfies MtgCardDef;
