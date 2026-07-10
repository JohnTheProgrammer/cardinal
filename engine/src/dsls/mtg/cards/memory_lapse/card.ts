import { MtgCardDef } from '../../types.js';
import { targetStackSpell } from '../../utils.js';

export const memory_lapse = {
            id: 'memory_lapse', name: 'Memory Lapse', types: ['instant'], manaCost: '1U',
            text: "Counter target spell. If that spell is countered this way, put it on top of its owner's library instead of into that player's graveyard.",
            validateTargets: targetStackSpell(),
            resolveEffect: (_s, _i, _c, targets) => [
                { type: 'SPELL_COUNTERED', payload: { targetId: targets[0]!, toZone: 'deck', toIndex: 0 } },
            ],
        } satisfies MtgCardDef;
