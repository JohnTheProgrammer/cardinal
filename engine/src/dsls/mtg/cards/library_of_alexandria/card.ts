import { MtgCardDef } from '../../types.js';

export const library_of_alexandria = {
            id: 'library_of_alexandria', name: 'Library of Alexandria', types: ['land'],
            text: '{T}: Add {C}. {T}: Draw a card. Activate only if you have exactly seven cards in hand.',
            manaAbilities: { c: { produces: 'C' } },
            abilities: {
                study: {
                    name: 'Library of Alexandria: draw a card', tapCost: true,
                    activationCondition: (state, _source, controllerId) =>
                        (state.fields.hand[controllerId] || []).length === 7
                            ? true : 'Activate only if you have exactly seven cards in hand.',
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string } },
                    ],
                },
            },
        } satisfies MtgCardDef;
