import { MtgCardDef } from '../../types.js';
import { targetStackSpell } from '../../utils.js';

export const counterspell = {
            id: 'counterspell', name: 'Counterspell', types: ['instant'], manaCost: 'UU',
            text: 'Counter target spell.',
            validateTargets: targetStackSpell(),
            resolveEffect: (_s, _i, _c, targets) => [{ type: 'SPELL_COUNTERED', payload: { targetId: targets[0]! } }],
        } satisfies MtgCardDef;
