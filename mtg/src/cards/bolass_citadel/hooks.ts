/** Bespoke hooks for bolass_citadel — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                tribute: {
                    name: "Bolas's Citadel: sacrifice ten nonland permanents — each opponent loses 10",
                    tapCost: true,
                    costComponents: { sacrifice: { count: 10, nonland: true } },
                    resolveEffect: (state, instance, controllerId, _t) =>
                        state.players.filter(p => p !== controllerId).map(p =>
                            modifyCounter({ counterId: 'health', playerId: p, operation: 'add', value: -10 })),
                },
            };
