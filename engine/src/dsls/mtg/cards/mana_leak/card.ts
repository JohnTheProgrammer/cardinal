import { MtgCardDef } from '../../types.js';
import { postPayOrCounter, targetStackSpell } from '../../utils.js';

export const mana_leak = {
            id: 'mana_leak', name: 'Mana Leak', types: ['instant'], manaCost: '1U',
            text: 'Counter target spell unless its controller pays {3}.',
            validateTargets: targetStackSpell(),
            resolveEffect: (state, _i, _c, targets) =>
                postPayOrCounter(state, state.fields.stack.find(c => c.id === targets[0])!, 3),
        } satisfies MtgCardDef;
