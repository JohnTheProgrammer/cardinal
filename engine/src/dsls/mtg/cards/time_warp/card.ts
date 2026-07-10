import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const time_warp = {
            id: 'time_warp', name: 'Time Warp', types: ['sorcery'], manaCost: '3UU',
            text: 'Target player takes an extra turn after this one.',
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!)
                    ? true : 'Requires one target player.',
            resolveEffect: (state, _i, _c, targets) => [
                modifyCounter({ counterId: 'extra_turns', playerId: targets[0]!, operation: 'add', value: 1 }),
            ],
        } satisfies MtgCardDef;
