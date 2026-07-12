/** Bespoke hooks for day_of_judgment — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { destroyPermanent } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state) => state.players.flatMap(pid =>
                (state.fields.battlefield[pid] || [])
                    .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature'))
                    .flatMap(c => destroyPermanent(state, c.id)));
