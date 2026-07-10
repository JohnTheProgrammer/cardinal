import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { destroyPermanent } from '../../utils.js';

export const damnation = {
            id: 'damnation', name: 'Damnation', types: ['sorcery'], manaCost: '2BB',
            text: "Destroy all creatures. They can't be regenerated.",
            resolveEffect: (state) => state.players.flatMap(pid =>
                (state.fields.battlefield[pid] || [])
                    .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                    .flatMap(c => destroyPermanent(state, c.id))),
        } satisfies MtgCardDef;
