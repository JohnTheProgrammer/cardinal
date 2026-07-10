import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent } from '../../utils.js';

export const vindicate = {
            id: 'vindicate', name: 'Vindicate', types: ['sorcery'], manaCost: '1WB',
            text: 'Destroy target permanent.',
            validateTargets: (state, targets) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                return loc && loc.fieldName === 'battlefield' ? true : 'Target a permanent.';
            },
            resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
        } satisfies MtgCardDef;
