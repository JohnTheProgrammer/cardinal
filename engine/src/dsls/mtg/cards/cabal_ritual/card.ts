import { MtgCardDef } from '../../types.js';
import { addFloatingMana } from '../../utils.js';

export const cabal_ritual = {
            id: 'cabal_ritual', name: 'Cabal Ritual', types: ['instant'], manaCost: '1B',
            text: 'Add {B}{B}{B}. Threshold — Add {B}{B}{B}{B}{B} instead if there are seven or more cards in your graveyard.',
            resolveEffect: (state, _i, controllerId) => {
                const threshold = (state.fields.graveyard[controllerId] || []).length >= 7;
                return [
                    addFloatingMana(controllerId, threshold ? 'BBBBB' : 'BBB'),
                ];
            },
        } satisfies MtgCardDef;
