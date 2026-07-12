/** Bespoke hooks for goblin_bombardment — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                bombard: {
                    name: 'Goblin Bombardment: sacrifice a creature, 1 damage to any target',
                    costComponents: { sacrifice: { type: 'creature', count: 1 } },
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (_s, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 1, sourceId: instance.counters!.source as string } },
                    ],
                },
            };
