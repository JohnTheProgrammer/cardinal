import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, calculateToughness, destroyPermanent, targetCreature } from '../../utils.js';

export const cut_down = {
            id: 'cut_down', name: 'Cut Down', types: ['instant'], manaCost: 'B',
            text: 'Destroy target creature with total power and toughness 5 or less.',
            validateTargets: (state, targets, casterId) => {
                const base = targetCreature('a creature on the battlefield')(state, targets, casterId);
                if (base !== true) return base;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                const perm = loc.entity as MtgCardInstance;
                if (calculatePower(state, perm) + calculateToughness(state, perm) > 5) {
                    return `'${perm.name}' has total power and toughness greater than 5.`;
                }
                return true;
            },
            resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
        } satisfies MtgCardDef;
