import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';

export const wheel_of_fortune = {
            id: 'wheel_of_fortune', name: 'Wheel of Fortune', types: ['sorcery'], manaCost: '2R',
            text: 'Each player discards their hand, then draws seven cards.',
            // Symmetric, but opponent-CONTROLLED: an opponent's Wheel can't make
            // a Tamiyo controller discard (they keep their hand and still draw).
            // Stamp causer = Wheel's controller; the replacement blocks only the
            // discards where the discarder is a protected opponent of the causer.
            resolveEffect: (state, _i, controllerId) => [
                ...state.players.flatMap(pid =>
                    (state.fields.hand[pid] || []).map(c => ({ type: 'DISCARD_CARD', payload: { playerId: pid, cardId: c.id, causedBy: controllerId } } as GameAction))),
                ...state.players.map(pid => ({ type: 'DRAW_CARD', payload: { playerId: pid, count: 7 } } as GameAction)),
            ],
        } satisfies MtgCardDef;
