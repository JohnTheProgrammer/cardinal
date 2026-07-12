/** Bespoke hooks for timetwister — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

            // Timetwister itself is still ON THE STACK here; its terminal step
            // (default: graveyard) runs after — so it lands in the fresh
            // graveyard. That IS the real rule (Gatherer 2004-10-04: the
            // spell is in neither hand nor graveyard while resolving, so it
            // is not shuffled in; it goes to the graveyard afterwards).
export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state) => state.players.flatMap(pid => [
                ...[...(state.fields.hand[pid] || []), ...(state.fields.graveyard[pid] || [])].map(c =>
                    moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: pid })),
                shuffleFieldAction({ field: 'deck', playerId: pid }),
                { type: 'DRAW_CARD', payload: { playerId: pid, count: 7 } } as GameAction,
            ]);
