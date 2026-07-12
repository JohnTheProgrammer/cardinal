/** Bespoke hooks for library_of_alexandria — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                study: {
                    name: 'Library of Alexandria: draw a card', tapCost: true,
                    activationCondition: (state, _source, controllerId) =>
                        (state.fields.hand[controllerId] || []).length === 7
                            ? true : 'Activate only if you have exactly seven cards in hand.',
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } },
                    ],
                },
            };
