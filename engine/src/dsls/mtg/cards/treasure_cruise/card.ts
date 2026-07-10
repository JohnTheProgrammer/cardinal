import { MtgCardDef } from '../../types.js';

export const treasure_cruise = {
            id: 'treasure_cruise', name: 'Treasure Cruise', types: ['sorcery'], manaCost: '7U',
            text: 'Delve. Draw three cards.',
            delve: true,
            resolveEffect: (_state, _i, controllerId, _targets) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 3 } },
            ],
        } satisfies MtgCardDef;
