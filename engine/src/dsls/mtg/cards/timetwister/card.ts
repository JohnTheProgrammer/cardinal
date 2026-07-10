import { shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const timetwister = {
            id: 'timetwister', name: 'Timetwister', types: ['sorcery'], manaCost: '2U',
            text: 'Each player shuffles their hand and graveyard into their library, then draws seven cards.',
            // Timetwister itself is still ON THE STACK here; its terminal step
            // (default: graveyard) runs after — so it lands in the fresh
            // graveyard. That IS the real rule (Gatherer 2004-10-04: the
            // spell is in neither hand nor graveyard while resolving, so it
            // is not shuffled in; it goes to the graveyard afterwards).
            resolveEffect: (state) => state.players.flatMap(pid => [
                ...[...(state.fields.hand[pid] || []), ...(state.fields.graveyard[pid] || [])].map(c =>
                    moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: pid })),
                shuffleFieldAction({ field: 'deck', playerId: pid }),
                { type: 'DRAW_CARD', payload: { playerId: pid, count: 7 } } as GameAction,
            ]),
        } satisfies MtgCardDef;
