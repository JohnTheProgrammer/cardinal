import { MtgCardDef } from '../../types.js';
import { postPayOrCounter, targetStackSpell } from '../../utils.js';

export const miscalculation = {
            id: 'miscalculation', name: 'Miscalculation', types: ['instant'], manaCost: '1U',
            text: 'Counter target spell unless its controller pays {2}. Cycling {2}',
            cycling: { cost: '2' },
            validateTargets: targetStackSpell(),
            resolveEffect: (state, _i, _c, targets) =>
                postPayOrCounter(state, state.fields.stack.find(c => c.id === targets[0])!, 2),
        } satisfies MtgCardDef;
