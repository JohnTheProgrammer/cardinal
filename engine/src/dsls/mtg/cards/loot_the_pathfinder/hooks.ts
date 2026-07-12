/** Bespoke hooks for loot_the_pathfinder — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                insight: {
                    name: 'Loot (exhaust): draw three cards', manaCost: 'U', tapCost: true, exhaust: true,
                    resolveEffect: (_state, _i, controllerId, _t) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 3 } },
                    ],
                },
                blast: {
                    name: 'Loot (exhaust): 3 damage to any target', manaCost: 'R', tapCost: true, exhaust: true,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (_state, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 3, sourceId: instance.counters?.source } },
                    ],
                },
            };
