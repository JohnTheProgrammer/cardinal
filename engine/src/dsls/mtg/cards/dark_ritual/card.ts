import { MtgCardDef } from '../../types.js';
import { addFloatingMana } from '../../utils.js';

export const dark_ritual = {
            id: 'dark_ritual', name: 'Dark Ritual', types: ['instant'], manaCost: 'B',
            text: 'Add {B}{B}{B}.',
            resolveEffect: (_state, _i, controllerId) => [
                addFloatingMana(controllerId, 'BBB'),
            ],
        } satisfies MtgCardDef;
