/** Bespoke hooks for wheel_of_fortune — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';

            // Symmetric, but opponent-CONTROLLED: an opponent's Wheel can't make
            // a Tamiyo controller discard (they keep their hand and still draw).
            // Stamp causer = Wheel's controller; the replacement blocks only the
            // discards where the discarder is a protected opponent of the causer.
export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId) => [
                ...state.players.flatMap(pid =>
                    (state.fields.hand[pid] || []).map(c => ({ type: 'DISCARD_CARD', payload: { playerId: pid, cardId: c.id, causedBy: controllerId } } as GameAction))),
                ...state.players.map(pid => ({ type: 'DRAW_CARD', payload: { playerId: pid, count: 7 } } as GameAction)),
            ];
