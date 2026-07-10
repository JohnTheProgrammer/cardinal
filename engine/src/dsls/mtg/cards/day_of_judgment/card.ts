import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { destroyPermanent } from '../../utils.js';

/**
         * Day of Judgment — "Destroy all creatures." Routed through the shared
         * `destroyPermanent` (not a hand-rolled CREATURE_DIED) so CR 702.12
         * indestructible creatures are correctly skipped — matching Damnation
         * and every other board wipe in this pool. One simultaneous batch —
         * the board wipe that makes the APNAP test case go.
         */
export const day_of_judgment = {
            id: 'day_of_judgment', name: 'Day of Judgment', types: ['sorcery'], manaCost: '2WW',
            text: 'Destroy all creatures.',
            resolveEffect: (state) => state.players.flatMap(pid =>
                (state.fields.battlefield[pid] || [])
                    .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                    .flatMap(c => destroyPermanent(state, c.id))),
        } satisfies MtgCardDef;
