import { MtgCardDef } from '../../types.js';
import { destroyPermanent, targetCreatureOrPlaneswalker } from '../../utils.js';

/** Bitter Triumph — "as an additional cost … discard a card or pay 3
         *  life": a mandatory CHOICE of costs, modeled as requiresMethod +
         *  two methods that both include the printed {1}{B}. */
export const bitter_triumph = {
            id: 'bitter_triumph', name: 'Bitter Triumph', types: ['instant'], manaCost: '1B',
            text: 'As an additional cost to cast this spell, discard a card or pay 3 life. Destroy target creature or planeswalker.',
            requiresMethod: true,
            alternateCosts: {
                discard: { name: 'Discard a card', cost: { mana: '1B', discard: { count: 1 } } },
                life: { name: 'Pay 3 life', cost: { mana: '1B', life: 3 } },
            },
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
        } satisfies MtgCardDef;
