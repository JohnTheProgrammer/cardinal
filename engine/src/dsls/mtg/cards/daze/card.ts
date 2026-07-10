import { MtgCardDef } from '../../types.js';
import { postPayOrCounter, targetStackSpell } from '../../utils.js';

export const daze = {
            id: 'daze', name: 'Daze', types: ['instant'], manaCost: '1U',
            text: "You may return an Island you control to its owner's hand rather than pay this spell's mana cost. Counter target spell unless its controller pays {1}.",
            alternateCosts: {
                pitch: { name: "Return an Island you control to its owner's hand", cost: { returnToHand: { subtype: 'Island', count: 1 } } },
            },
            validateTargets: targetStackSpell(),
            resolveEffect: (state, _i, _c, targets) =>
                postPayOrCounter(state, state.fields.stack.find(c => c.id === targets[0])!, 1),
        } satisfies MtgCardDef;
