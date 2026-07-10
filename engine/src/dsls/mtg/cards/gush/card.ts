import { MtgCardDef } from '../../types.js';

export const gush = {
            id: 'gush', name: 'Gush', types: ['instant'], manaCost: '4U',
            text: "You may return two Islands you control to their owner's hand rather than pay this spell's mana cost. Draw two cards.",
            alternateCosts: {
                pitch: { name: "Return two Islands you control to their owner's hand", cost: { returnToHand: { subtype: 'Island', count: 2 } } },
            },
            // ONE chained draw (payload.count) — sibling DRAW_CARDs would read
            // the same top card (the simultaneity law, spec §4.1a).
            resolveEffect: (_state, _i, controllerId) => [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
            ],
        } satisfies MtgCardDef;
