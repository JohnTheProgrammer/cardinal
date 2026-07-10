import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const jace_wielder_of_mysteries = {
            id: 'jace_wielder_of_mysteries', name: 'Jace, Wielder of Mysteries', types: ['planeswalker'], manaCost: '1UUU',
            text: 'If you would draw a card while your library has no cards in it, you win the game instead. +1: Target player mills two cards. Draw a card. −8: Draw seven cards. Then if your library has no cards in it, you win the game.',
            supertypes: ['Legendary'], subtypes: ['Jace'], loyalty: 4,
            winOnEmptyDraw: true,
            abilities: {
                erode_mind: {
                    name: 'Jace +1: target player mills two; draw a card', loyaltyCost: 1,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires one target player.',
                    resolveEffect: (state, instance, controllerId, targets) => [
                        ...(state.fields.deck[targets[0]!] || []).slice(0, 2).map(c =>
                            moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: targets[0]! })),
                        { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                    ],
                },
                mind_flood: {
                    name: 'Jace −8: draw seven; empty library wins', loyaltyCost: -8,
                    resolveEffect: (state, _i, controllerId, _t) => {
                        const n = (state.fields.deck[controllerId] || []).length;
                        // Deterministic at resolution: drawing 7 from a ≤7-card
                        // library empties it — "then … you win the game".
                        const draws: GameAction[] = n > 0
                            ? [{ type: 'DRAW_CARD', payload: { playerId: controllerId, ...(Math.min(n, 7) > 1 ? { count: Math.min(n, 7) } : {}) } }]
                            : [];
                        return n <= 7
                            ? [...draws,
                               modifyCounter({ counterId: 'winner', operation: 'set', value: controllerId }),
                               modifyCounter({ counterId: 'game_over', operation: 'set', value: true })]
                            : [{ type: 'DRAW_CARD', payload: { playerId: controllerId, count: 7 } }];
                    },
                },
            },
        } satisfies MtgCardDef;
