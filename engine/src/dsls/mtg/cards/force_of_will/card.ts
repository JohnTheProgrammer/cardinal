import { MtgCardDef } from '../../types.js';
import { targetStackSpell } from '../../utils.js';

export const force_of_will = {
            id: 'force_of_will', name: 'Force of Will', types: ['instant'], manaCost: '3UU',
            text: "You may pay 1 life and exile a blue card from your hand rather than pay this spell's mana cost. Counter target spell.",
            alternateCosts: {
                pitch: { name: 'Pay 1 life and exile a blue card from your hand', cost: { life: 1, exileFromHand: { colors: ['U'], count: 1 } } },
            },
            validateTargets: targetStackSpell(),
            resolveEffect: (_state, _i, _c, targets) => [
                { type: 'SPELL_COUNTERED', payload: { targetId: targets[0]! } },
            ],
        } satisfies MtgCardDef;
