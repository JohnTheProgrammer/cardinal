import { MtgCardDef } from '../../types.js';
import { postPayOrCounter, targetStackSpell } from '../../utils.js';

export const mana_tithe = {
            id: 'mana_tithe', name: 'Mana Tithe', types: ['instant'], manaCost: 'W',
            text: 'Counter target spell unless its controller pays {1}.',
            validateTargets: targetStackSpell(),
            resolveEffect: (state, _i, _c, targets) =>
                postPayOrCounter(state, state.fields.stack.find(c => c.id === targets[0])!, 1),
        } satisfies MtgCardDef;
