import { findEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const echo_of_eons = {
            id: 'echo_of_eons', name: 'Echo of Eons', types: ['sorcery'], manaCost: '4UU',
            text: 'Each player shuffles their hand and graveyard into their library, then draws seven cards. Flashback {2}{U}.',
            graveyardCasting: { method: 'flashback', destination: 'exile' },
            alternateCosts: {
                flashback: {
                    name: 'Flashback {2}{U}', cost: { mana: '2U' },
                    available: (state, card) =>
                        findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id)?.fieldName === 'graveyard'
                            ? true : 'Flashback casts from the graveyard.',
                },
            },
            resolveEffect: (state) => state.players.flatMap(pid => [
                ...[...(state.fields.hand[pid] || []), ...(state.fields.graveyard[pid] || [])].map(c =>
                    moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: pid })),
                shuffleFieldAction({ field: 'deck', playerId: pid }),
                { type: 'DRAW_CARD', payload: { playerId: pid, count: 7 } } as GameAction,
            ]),
        } satisfies MtgCardDef;
