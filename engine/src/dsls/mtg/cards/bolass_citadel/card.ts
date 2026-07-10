import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const bolass_citadel = {
            id: 'bolass_citadel', name: "Bolas's Citadel", types: ['artifact'], manaCost: '3BBB',
            text: 'You may look at the top card of your library any time. You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost. {T}, Sacrifice ten nonland permanents: Each opponent loses 10 life.',
            supertypes: ['Legendary'],
            // Casting/playing from the top is the generic `castFromLibraryTop`
            // flag (method 'citadel', costMode 'life' = pay life equal to mana
            // value) — consulted by core via libraryTopCostMode /
            // controlsLibraryTopCaster (computeCastCost, locateCastableCard,
            // PLAY_LAND's deck-top branch), no entityId. The passive "look at the
            // top card" is a client affordance over the same permission.
            castFromLibraryTop: { method: 'citadel', costMode: 'life' },
            abilities: {
                tribute: {
                    name: "Bolas's Citadel: sacrifice ten nonland permanents — each opponent loses 10",
                    tapCost: true,
                    costComponents: { sacrifice: { count: 10, nonland: true } },
                    resolveEffect: (state, instance, controllerId, _t) =>
                        state.players.filter(p => p !== controllerId).map(p =>
                            modifyCounter({ counterId: 'health', playerId: p, operation: 'add', value: -10 })),
                },
            },
        } satisfies MtgCardDef;
