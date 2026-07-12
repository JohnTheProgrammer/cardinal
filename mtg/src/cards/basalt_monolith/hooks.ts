/** Bespoke hooks for basalt_monolith — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                untap: {
                    name: 'Basalt Monolith: untap', text: '{3}: Untap Basalt Monolith.', manaCost: '3',
                    resolveEffect: (_state, instance, _controller, _targets) => [
                        modifyEntityCounter({ entityId: instance.counters!.source as string, counterKey: 'tapped', operation: 'set', value: false }),
                    ],
                },
            };
