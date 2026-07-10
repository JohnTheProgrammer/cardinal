import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const nights_whisper = {
            id: 'nights_whisper', name: "Night's Whisper", types: ['sorcery'], manaCost: '1B',
            text: 'You draw two cards and lose 2 life.',
            resolveEffect: (_s, _i, controllerId, _t) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -2 }),
            ],
        } satisfies MtgCardDef;
