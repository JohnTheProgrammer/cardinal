import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';

export const zuran_orb = {
            id: 'zuran_orb', name: 'Zuran Orb', types: ['artifact'], manaCost: '0',
            text: 'Sacrifice a land: You gain 2 life.',
            abilities: {
                gain: {
                    name: 'Zuran Orb: sacrifice a land, gain 2 life',
                    text: 'Sacrifice a land: You gain 2 life.',
                    costComponents: { sacrifice: { type: 'land', count: 1 } },
                    // First life-gain in the pool — THROUGH gainLife, which
                    // consults the cant_gain_life flag (Screaming Nemesis).
                    resolveEffect: (state, _instance, controllerId) => gainLife(state, controllerId, 2),
                },
            },
        } satisfies MtgCardDef;
