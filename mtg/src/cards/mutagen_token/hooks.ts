/** Bespoke hooks for mutagen_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { targetCreature } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                infuse: {
                    name: 'Mutagen: put a +1/+1 counter on target creature',
                    manaCost: '1', tapCost: true, sacrificeSourceCost: true, sorceryOnly: true,
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (_state, _instance, _c, targets) =>
                        [modifyEntityCounter({ entityId: targets[0]!, counterKey: 'plus1', operation: 'add', value: 1 })],
                },
            };
