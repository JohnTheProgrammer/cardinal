import { MtgCardDef } from '../../types.js';
import { postPayOrCounter, targetStackSpell } from '../../utils.js';

export const spell_pierce = {
            id: 'spell_pierce', name: 'Spell Pierce', types: ['instant'], manaCost: 'U',
            text: 'Counter target noncreature spell unless its controller pays {2}.',
            validateTargets: targetStackSpell({ noncreature: true }),
            resolveEffect: (state, _i, _c, targets) =>
                postPayOrCounter(state, state.fields.stack.find(c => c.id === targets[0])!, 2),
        } satisfies MtgCardDef;
