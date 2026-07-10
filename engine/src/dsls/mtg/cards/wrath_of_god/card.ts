import { MtgCardDef } from '../../types.js';
import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { destroyPermanent } from '../../utils.js';

export const wrath_of_god = {
    id: 'wrath_of_god', name: 'Wrath of God', types: ['sorcery'], manaCost: '2WW',
    text: "Destroy all creatures. They can't be regenerated.",
    resolveEffect: (state) => state.players.flatMap(pid =>
        (state.fields.battlefield[pid] || [])
            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
            .flatMap(c => destroyPermanent(state, c.id))),
} satisfies MtgCardDef;
