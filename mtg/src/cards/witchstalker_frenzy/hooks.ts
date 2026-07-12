/** Bespoke hooks for witchstalker_frenzy — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const reduceCost: NonNullable<MtgCardDef['reduceCost']> = (state) => state.counters.creatures_attacked_this_turn ?? 0;

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_state, instance, _controller, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 5, sourceId: instance.id } },
            ];
