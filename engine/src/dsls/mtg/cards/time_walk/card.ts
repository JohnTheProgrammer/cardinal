import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const time_walk = {
            id: 'time_walk', name: 'Time Walk', types: ['sorcery'], manaCost: '1U',
            text: 'Take an extra turn after this one.',
            resolveEffect: (state, _i, controllerId, _t) => [
                modifyCounter({ counterId: 'extra_turns', playerId: controllerId, operation: 'add', value: 1 }),
            ],
        } satisfies MtgCardDef;
