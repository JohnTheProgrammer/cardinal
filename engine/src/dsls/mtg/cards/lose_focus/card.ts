import { MtgCardDef } from '../../types.js';
import { postPayOrCounter, targetStackSpell } from '../../utils.js';

export const lose_focus = {
            id: 'lose_focus', name: 'Lose Focus', types: ['instant'], manaCost: '1U',
            text: 'Replicate {U}. Counter target spell unless its controller pays {2}.',
            multikicker: 'U', replicate: true,
            validateTargets: targetStackSpell(),
            resolveEffect: (state, _i, _c, targets) => {
                const spell = state.fields.stack.find(c => c.id === targets[0]);
                return spell ? postPayOrCounter(state, spell, 2) : [];
            },
        } satisfies MtgCardDef;
