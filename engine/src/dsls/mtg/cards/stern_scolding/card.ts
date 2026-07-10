import { MtgCardDef } from '../../types.js';
import { targetStackSpell } from '../../utils.js';

export const stern_scolding = {
            id: 'stern_scolding', name: 'Stern Scolding', types: ['instant'], manaCost: 'U',
            text: 'Counter target creature spell with power or toughness 2 or less.',
            validateTargets: targetStackSpell({ creatureOnly: true, maxPowerOrToughness: 2 }),
            resolveEffect: (_state, _i, _c, targets) => [
                { type: 'SPELL_COUNTERED', payload: { targetId: targets[0]! } },
            ],
        } satisfies MtgCardDef;
