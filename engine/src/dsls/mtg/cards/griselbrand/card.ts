import { MtgCardDef } from '../../types.js';

export const griselbrand = {
            id: 'griselbrand', name: 'Griselbrand', types: ['creature'], manaCost: '4BBBB',
            text: 'Flying, lifelink. Pay 7 life: Draw seven cards.',
            supertypes: ['Legendary'], subtypes: ['Demon'],
            power: 7, toughness: 7, flying: true, lifelink: true,
            abilities: {
                feast: {
                    name: 'Griselbrand: pay 7 life, draw seven cards', text: 'Pay 7 life: Draw seven cards.',
                    costComponents: { life: 7 },
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: (instance.counters?.controller as string), count: 7 } },
                    ],
                },
            },
        } satisfies MtgCardDef;
