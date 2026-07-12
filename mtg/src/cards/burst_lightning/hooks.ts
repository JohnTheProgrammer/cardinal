/** Bespoke hooks for burst_lightning — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { chosenOptions } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_state, instance, _controller, targets) => [
                { type: 'DAMAGE_TARGET', payload: {
                    targetId: targets[0]!,
                    amount: chosenOptions(instance).includes('kicker') ? 4 : 2,
                    sourceId: instance.id,
                } },
            ];
