/** Bespoke hooks for mine_collapse — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                cave_in: {
                    name: 'Sacrifice a Mountain (your turn only)',
                    available: (state, _card, casterId) =>
                        state.turnState.activePlayerId === casterId ? true : "Mine Collapse's alternative cost is only available on your turn.",
                    cost: { sacrifice: { subtype: 'Mountain', count: 1 } },
                },
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_s, instance, _c, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 5, sourceId: instance.id } },
            ];
